import { encodeFields } from 'comunitis-client';
import {
  CONTENT_TYPES,
  LINK_FIELD_IDS,
} from '@brawn/core';
import { LINK_TYPE_TO_RELATION, THREADS_CHILD_LINK } from './constants';
import {
  decodeBody,
  encodeBody,
  validateChannelMemberFields,
  validateReadMarker,
  isContentType,
  type ChannelMemberFields,
  type ChannelRole,
  type ContentType,
  type LinkRecord,
  type LinkRelation,
  type NotifyLevel,
  type ReadMarkerFields,
  type ThreadRecord,
  type ThreadId,
} from '@brawn/core';
import { asThreadId } from '@brawn/core';
import { base64ToBytes } from './keys';
import type { BodyCipher } from './encryption';

export interface GraphResponseLike {
  Data?: Uint8Array | string;
  ErrCode?: number | null;
  Err?: string | null;
}

export interface RawFieldValue {
  Value?: unknown;
  Enabled?: boolean;
  EncryptionLevel?: number;
}

export interface RawObjectRow {
  ID: number | string;
  TypeID?: number;
  Enabled?: boolean;
  Deleted?: boolean;
  HardDeleted?: boolean;
  AddedTime?: number | string;
  Entries?: Array<{ Tim?: unknown }>;
  CachedValues?: Record<string, RawFieldValue | undefined>;
}

export interface RawLinkRow {
  ToID: number | string;
  ToType?: number;
  LinkTypeID: number;
  Deleted?: boolean;
  HardDeleted?: boolean;
  CachedValues?: Record<string, RawFieldValue | undefined>;
}

export class ComunitisQueryError extends Error {
  readonly code?: number;

  constructor(message: string, code?: number) {
    super(message);
    this.name = 'ComunitisQueryError';
    this.code = code;
  }
}

export function parseGraphResponse(response: GraphResponseLike): unknown {
  if (response.ErrCode != null && response.ErrCode !== 0) {
    throw new ComunitisQueryError(response.Err || `Comunitis graph query failed with code ${response.ErrCode}`, response.ErrCode);
  }
  const data = response.Data;
  if (data == null) return null;
  const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Comunitis graph query returned invalid JSON.');
  }
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value);
}

function readField(row: { CachedValues?: Record<string, RawFieldValue | undefined> }, id: number): unknown {
  return row.CachedValues?.[String(id)]?.Value;
}

function readFieldBytes(row: { CachedValues?: Record<string, RawFieldValue | undefined> }, id: number): Uint8Array {
  const value = readField(row, id);
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  if (typeof value === 'string') return base64ToBytes(value);
  const record = value as { data?: unknown } | null;
  if (record && typeof record === 'object' && typeof record.data === 'string') {
    return base64ToBytes(record.data);
  }
  return new Uint8Array();
}

/** Decode a graph-query timestamp (base64 8-byte little-endian ms, ms number or RFC3339). */
export function decodeTimestamp(value: unknown): string | undefined {
  let ms: number | undefined;
  if (typeof value === 'number' && Number.isFinite(value)) {
    ms = value;
  } else if (typeof value === 'bigint') {
    ms = Number(value);
  } else if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    if (/^\d+$/.test(trimmed)) ms = Number(trimmed);
    else if (/[-:T]/.test(trimmed)) {
      const parsed = Date.parse(trimmed);
      return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
    } else {
      const bytes = base64ToBytes(trimmed);
      if (bytes.length >= 8) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, 8);
        ms = Number(view.getBigUint64(0, true));
      }
    }
  } else if (value instanceof Uint8Array && value.length >= 8) {
    const view = new DataView(value.buffer, value.byteOffset, 8);
    ms = Number(view.getBigUint64(0, true));
  }
  if (ms === undefined || !Number.isFinite(ms) || ms <= 0) return undefined;
  if (ms < 1e11) ms *= 1000;
  return new Date(ms).toISOString();
}

function entryTimes(row: RawObjectRow): { createdAt?: string; updatedAt?: string } {
  let createdMs: number | undefined;
  let updatedMs: number | undefined;
  for (const entry of row.Entries ?? []) {
    const iso = decodeTimestamp(entry?.Tim);
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (createdMs === undefined || ms < createdMs) createdMs = ms;
    if (updatedMs === undefined || ms > updatedMs) updatedMs = ms;
  }
  return {
    ...(createdMs !== undefined ? { createdAt: new Date(createdMs).toISOString() } : {}),
    ...(updatedMs !== undefined ? { updatedAt: new Date(updatedMs).toISOString() } : {}),
  };
}

function threadIdOf(value: number | string): ThreadId {
  return asThreadId(BigInt(value).toString());
}

/** Ciphertext from Threads field 4, when this row uses the protected payload. */
export function protectedBodyBytes(row: RawObjectRow): Uint8Array | undefined {
  if (row.CachedValues?.['4']?.Value == null) return undefined;
  return readFieldBytes(row, 4);
}

/** Decode one Threads object row into a Brawn thread; returns null for other/unsupported types. */
export function decodeBrawnThreadRow(row: RawObjectRow, decryptedBody?: Uint8Array): ThreadRecord | null {
  if (!row || row.TypeID !== 3000) return null;
  if (row.Deleted || row.HardDeleted) return null;
  const contentType = asString(readField(row, 2));
  if (!isContentType(contentType)) return null;
  const rawBody = decryptedBody ?? readFieldBytes(row, 1);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return null;
  }
  let body: ThreadRecord['body'];
  try {
    body = decodeBody(contentType as ContentType, JSON.stringify(parsedJson)) as ThreadRecord['body'];
  } catch {
    // A newer major version or invalid Brawn body is skipped, not fatal.
    return null;
  }
  const times = entryTimes(row);
  const fallback = decodeTimestamp(row.AddedTime) ?? new Date().toISOString();
  const createdAt = times.createdAt ?? fallback;
  const updatedAt = times.updatedAt;
  return {
    id: threadIdOf(row.ID),
    contentType,
    body,
    createdAt,
    ...(updatedAt && updatedAt !== createdAt ? { updatedAt } : {}),
  } as ThreadRecord;
}

function decodeLinkFieldValues(
  relation: LinkRelation | 'child',
  row: RawLinkRow,
): Record<string, string> | undefined {
  const fields: Record<string, string> = {};
  if (relation === 'channelMember') {
    const role = asString(readField(row, LINK_FIELD_IDS.channelMember.role));
    const notify = asString(readField(row, LINK_FIELD_IDS.channelMember.notify));
    if (role) fields.role = role;
    if (notify) fields.notify = notify;
    const joinedAt = asString(readField(row, LINK_FIELD_IDS.channelMember.joinedAt));
    if (joinedAt) fields.joinedAt = joinedAt;
  } else if (relation === 'readMarker') {
    const lastReadAt = asString(readField(row, LINK_FIELD_IDS.readMarker.lastReadAt));
    const lastReadThread = asString(readField(row, LINK_FIELD_IDS.readMarker.lastReadThread));
    if (lastReadAt) fields.lastReadAt = lastReadAt;
    if (lastReadThread) fields.lastReadThread = lastReadThread;
  } else if (relation === 'workspaceMember') {
    const role = asString(readField(row, LINK_FIELD_IDS.workspaceMember.role));
    if (role) fields.role = role;
  }
  return Object.keys(fields).length > 0 ? fields : undefined;
}

/** Decode a link row returned by a graph query rooted at a known source thread. */
export function decodeLinkRow(
  linkTypeId: number,
  fromId: ThreadId,
  row: RawLinkRow,
  sourceCreatedAt: string,
): LinkRecord | null {
  if (row.Deleted || row.HardDeleted) return null;
  if (linkTypeId === THREADS_CHILD_LINK) return null;
  const relation = LINK_TYPE_TO_RELATION[linkTypeId];
  if (!relation) return null;
  const fields = decodeLinkFieldValues(relation, row);
  const joinedAt = relation === 'channelMember' ? fields?.joinedAt : undefined;
  return {
    id: `${relation}:${fromId}:${BigInt(row.ToID).toString()}`,
    relation,
    from: fromId,
    to: threadIdOf(row.ToID),
    ...(fields ? { fields } : {}),
    createdAt: joinedAt ?? sourceCreatedAt,
  };
}

/**
 * Decode a link row returned by a graph query rooted at the link's target
 * (`dir=to`). The row's ToID is the source endpoint; the queried thread is the
 * target endpoint.
 */
export function decodeIncomingLinkRow(
  linkTypeId: number,
  toId: ThreadId,
  row: RawLinkRow,
  sourceCreatedAt: string,
): LinkRecord | null {
  if (row.Deleted || row.HardDeleted) return null;
  if (linkTypeId === THREADS_CHILD_LINK) return null;
  const relation = LINK_TYPE_TO_RELATION[linkTypeId];
  if (!relation) return null;
  const fields = decodeLinkFieldValues(relation, row);
  const joinedAt = relation === 'channelMember' ? fields?.joinedAt : undefined;
  const fromId = threadIdOf(row.ToID);
  return {
    id: `${relation}:${fromId}:${toId}`,
    relation,
    from: fromId,
    to: toId,
    ...(fields ? { fields } : {}),
    createdAt: joinedAt ?? sourceCreatedAt,
  };
}

export function childTargetId(row: RawLinkRow): ThreadId | null {
  if (row.Deleted || row.HardDeleted) return null;
  return threadIdOf(row.ToID);
}

// ---------------------------------------------------------------------------
// Write encoding
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();

export function encodeThreadCreateFields(
  contentType: ContentType,
  body: unknown,
  options: { visibility?: 'public' | 'private' } = {},
): Uint8Array {
  const raw = encodeBody(contentType, body as never);
  const fields: Array<{ fieldId: number; updateType: number; encryptionLevel: number; value: Uint8Array }> = [
    { fieldId: 1, updateType: 1, encryptionLevel: 0, value: encoder.encode(raw) },
    { fieldId: 2, updateType: 1, encryptionLevel: 0, value: encoder.encode(contentType) },
  ];
  // Visibility is deliberate clear routing metadata used by the server-side
  // Brawn resource policy. It never contains message content.
  if (contentType === 'brawn.channel.1') {
    fields.push({
      fieldId: 3,
      updateType: 1,
      encryptionLevel: 0,
      value: encoder.encode(options.visibility === 'private' ? 'brawn.visibility=private' : 'brawn.visibility=public'),
    });
  }
  return encodeFields(fields);
}

export function encodeBodyUpdateFields(contentType: ContentType, body: unknown): Uint8Array {
  const raw = encodeBody(contentType, body as never);
  return encodeFields([
    { fieldId: 1, updateType: 1, encryptionLevel: 0, value: encoder.encode(raw) },
  ]);
}

function channelSettingField(visibility: 'public' | 'private' | undefined) {
  if (!visibility) return null;
  return {
    fieldId: 3,
    updateType: 1,
    encryptionLevel: 0,
    value: encoder.encode(visibility === 'private' ? 'brawn.visibility=private' : 'brawn.visibility=public'),
  };
}

/**
 * Encode a new protected Brawn thread: ciphertext goes to Threads field 4 at
 * native encryption level 1, while type and visibility stay clear so the
 * server-side resource policy can enforce access. Field 1 is not written.
 */
export async function encodeProtectedThreadCreateFields(
  contentType: ContentType,
  body: unknown,
  cipher: BodyCipher,
  options: { visibility?: 'public' | 'private' } = {},
): Promise<Uint8Array> {
  const raw = encoder.encode(encodeBody(contentType, body as never));
  const ciphertext = await cipher.encrypt(raw);
  const visibility = channelSettingField(contentType === 'brawn.channel.1' ? options.visibility ?? 'public' : options.visibility);
  return encodeFields([
    { fieldId: 4, updateType: 1, encryptionLevel: 1, value: ciphertext },
    { fieldId: 2, updateType: 1, encryptionLevel: 0, value: encoder.encode(contentType) },
    ...(visibility ? [visibility] : []),
  ]);
}

export async function encodeProtectedBodyUpdateFields(
  contentType: ContentType,
  body: unknown,
  cipher: BodyCipher,
): Promise<Uint8Array> {
  const raw = encoder.encode(encodeBody(contentType, body as never));
  return encodeFields([
    { fieldId: 4, updateType: 1, encryptionLevel: 1, value: await cipher.encrypt(raw) },
  ]);
}

export function encodeChannelVisibilitySetting(visibility: 'public' | 'private'): Uint8Array {
  return encodeFields([
    {
      fieldId: 3,
      updateType: 1,
      encryptionLevel: 0,
      value: encoder.encode(visibility === 'private' ? 'brawn.visibility=private' : 'brawn.visibility=public'),
    },
  ]);
}

export function encodeWorkspaceMemberLinkFields(role: string): Uint8Array {
  return encodeFields([
    {
      fieldId: LINK_FIELD_IDS.workspaceMember.role,
      updateType: 1,
      encryptionLevel: 0,
      value: encoder.encode(role),
    },
  ]);
}

export function encodeChannelMemberLinkFields(fields: ChannelMemberFields): Uint8Array {
  const clean = validateChannelMemberFields(fields.role, fields.notify, fields.joinedAt);
  const defs: Array<{ fieldId: number; updateType: number; encryptionLevel: number; value: Uint8Array }> = [
    { fieldId: LINK_FIELD_IDS.channelMember.role, updateType: 1, encryptionLevel: 0, value: encoder.encode(clean.role) },
    { fieldId: LINK_FIELD_IDS.channelMember.notify, updateType: 1, encryptionLevel: 0, value: encoder.encode(clean.notify) },
  ];
  if (clean.joinedAt) {
    defs.push({
      fieldId: LINK_FIELD_IDS.channelMember.joinedAt,
      updateType: 1,
      encryptionLevel: 0,
      value: encoder.encode(clean.joinedAt),
    });
  }
  return encodeFields(defs);
}

export function encodeReadMarkerLinkFields(fields: ReadMarkerFields): Uint8Array {
  validateReadMarker(fields.lastReadAt, fields.lastReadThread);
  const defs: Array<{ fieldId: number; updateType: number; encryptionLevel: number; value: Uint8Array }> = [
    { fieldId: LINK_FIELD_IDS.readMarker.lastReadAt, updateType: 1, encryptionLevel: 0, value: encoder.encode(fields.lastReadAt) },
  ];
  if (fields.lastReadThread) {
    defs.push({
      fieldId: LINK_FIELD_IDS.readMarker.lastReadThread,
      updateType: 1,
      encryptionLevel: 0,
      value: encoder.encode(fields.lastReadThread),
    });
  }
  return encodeFields(defs);
}

export function encodeDefaultChannelMember(role: ChannelRole, notify: NotifyLevel, joinedAt?: string): Uint8Array {
  return encodeChannelMemberLinkFields({ role, notify, ...(joinedAt ? { joinedAt } : {}) });
}

export const BRAWN_CONTENT_TYPES = CONTENT_TYPES;

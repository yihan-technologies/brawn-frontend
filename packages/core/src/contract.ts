import {
  CONTENT_TYPES,
  LIMITS,
  MESSAGE_FORMAT_MARKDOWN,
  SCHEMA_VERSION,
  type ChannelRole,
  type ContentType,
  type DirectoryKind,
  type MessageState,
  type NotificationKind,
  type NotifyLevel,
} from './constants';

export interface OrgBody {
  schemaVersion: 1;
  name: string;
  slug: string;
  description?: string;
}

export interface DirectoryBody {
  schemaVersion: 1;
  kind: DirectoryKind;
}

export interface ChannelBody {
  schemaVersion: 1;
  name: string;
  topic?: string;
  purpose?: string;
  archived?: boolean;
}

export interface MemberStatus {
  text: string;
  emoji?: string;
}

export interface MemberBody {
  schemaVersion: 1;
  handle: string;
  displayName: string;
  accountId: string;
  title?: string;
  bio?: string;
  pronouns?: string;
  accent?: string;
  status?: MemberStatus;
}

export interface MessageBody {
  schemaVersion: 1;
  format: typeof MESSAGE_FORMAT_MARKDOWN;
  text: string;
  state: MessageState;
  broadcast?: boolean;
}

export interface InboxBody {
  schemaVersion: 1;
}

export interface NotificationBody {
  schemaVersion: 1;
  kind: NotificationKind;
  /** Denormalized fallback for the notification.subject link. */
  subjectId?: string;
  /** Marks a stale projection entry without deleting the thread. */
  hidden?: boolean;
}

export interface BodyByContentType {
  [CONTENT_TYPES.org]: OrgBody;
  [CONTENT_TYPES.directory]: DirectoryBody;
  [CONTENT_TYPES.channel]: ChannelBody;
  [CONTENT_TYPES.member]: MemberBody;
  [CONTENT_TYPES.message]: MessageBody;
  [CONTENT_TYPES.inbox]: InboxBody;
  [CONTENT_TYPES.notification]: NotificationBody;
}

export type BrawnBody = BodyByContentType[ContentType];

export class ContractError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(field ? `brawn: ${field}: ${message}` : `brawn: ${message}`);
    this.name = 'ContractError';
    this.field = field;
  }
}

export class UnsupportedContentTypeError extends Error {
  readonly contentType: string;

  constructor(contentType: string) {
    super(
      `brawn: unsupported content type "${contentType}" (this client understands schema version 1 content types)`,
    );
    this.name = 'UnsupportedContentTypeError';
    this.contentType = contentType;
  }
}

export function isContentType(value: string): value is ContentType {
  return (Object.values(CONTENT_TYPES) as string[]).includes(value);
}

const slugPattern = /^[a-z0-9][a-z0-9-]{1,47}$/;
const channelNamePattern = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const handlePattern = /^[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*$/;
const accountIdPattern = /^[0-9]{1,64}$/;
const accentPattern = /^[a-z][a-z0-9-]{1,23}$/;
const controlPattern = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const mentionPattern = /(?:^|[^a-zA-Z0-9_])@([a-z0-9][a-z0-9_-]*(?:\.[a-z0-9_-]+)*)/g;

function charLength(value: string): number {
  return [...value].length;
}

function requireRecord(value: unknown, field = 'body'): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ContractError(field, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function requireVersion(record: Record<string, unknown>): void {
  if (record.schemaVersion !== SCHEMA_VERSION) {
    throw new ContractError('schemaVersion', `must be ${SCHEMA_VERSION}`);
  }
}

function requireText(record: Record<string, unknown>, field: string, max: number): string {
  const value = record[field];
  if (typeof value !== 'string') throw new ContractError(field, 'must be a string');
  if (value.trim() === '') throw new ContractError(field, 'must not be empty');
  if (charLength(value) > max) throw new ContractError(field, `must be at most ${max} characters`);
  if (controlPattern.test(value)) throw new ContractError(field, 'must not contain control characters');
  return value;
}

function optionalText(record: Record<string, unknown>, field: string, max: number): string | undefined {
  const value = record[field];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw new ContractError(field, 'must be a string');
  if (charLength(value) > max) throw new ContractError(field, `must be at most ${max} characters`);
  if (controlPattern.test(value)) throw new ContractError(field, 'must not contain control characters');
  return value;
}

function requirePattern(
  record: Record<string, unknown>,
  field: string,
  pattern: RegExp,
  description: string,
): string {
  const value = requireText(record, field, 200);
  if (!pattern.test(value)) throw new ContractError(field, `must be ${description}`);
  return value;
}

function validateOrg(record: Record<string, unknown>): OrgBody {
  requireVersion(record);
  return {
    schemaVersion: 1,
    name: requireText(record, 'name', LIMITS.orgName),
    slug: requirePattern(record, 'slug', slugPattern, 'lowercase letters, digits and hyphens'),
    ...(optionalText(record, 'description', 500) ? { description: String(record.description) } : {}),
  };
}

function validateDirectory(record: Record<string, unknown>): DirectoryBody {
  requireVersion(record);
  const kind = record.kind;
  if (kind !== 'channels' && kind !== 'members' && kind !== 'notifications') {
    throw new ContractError('kind', 'must be channels, members or notifications');
  }
  return { schemaVersion: 1, kind };
}

function validateChannel(record: Record<string, unknown>): ChannelBody {
  requireVersion(record);
  const topic = optionalText(record, 'topic', LIMITS.channelTopic);
  const purpose = optionalText(record, 'purpose', LIMITS.channelPurpose);
  if (record.archived !== undefined && typeof record.archived !== 'boolean') {
    throw new ContractError('archived', 'must be a boolean');
  }
  return {
    schemaVersion: 1,
    name: requirePattern(record, 'name', channelNamePattern, 'lowercase letters, digits, - and _'),
    ...(topic ? { topic } : {}),
    ...(purpose ? { purpose } : {}),
    ...(record.archived === true ? { archived: true } : {}),
  };
}

function validateMember(record: Record<string, unknown>): MemberBody {
  requireVersion(record);
  const title = optionalText(record, 'title', LIMITS.memberTitle);
  const bio = optionalText(record, 'bio', LIMITS.memberBio);
  const pronouns = optionalText(record, 'pronouns', 40);
  let accent: string | undefined;
  if (record.accent !== undefined && record.accent !== '') {
    accent = requirePattern(record, 'accent', accentPattern, 'a lowercase palette name');
  }
  let status: MemberStatus | undefined;
  if (record.status !== undefined) {
    const rawStatus = requireRecord(record.status, 'status');
    const text = requireText(rawStatus, 'text', LIMITS.statusText);
    const emoji = optionalText(rawStatus, 'emoji', 16);
    status = { text, ...(emoji ? { emoji } : {}) };
  }
  return {
    schemaVersion: 1,
    handle: requirePattern(record, 'handle', handlePattern, 'lowercase letters, digits, ., _ and -'),
    displayName: requireText(record, 'displayName', LIMITS.memberName),
    accountId: requirePattern(record, 'accountId', accountIdPattern, 'a decimal Comunitis account ID'),
    ...(title ? { title } : {}),
    ...(bio ? { bio } : {}),
    ...(pronouns ? { pronouns } : {}),
    ...(accent ? { accent } : {}),
    ...(status ? { status } : {}),
  };
}

function validateMessage(record: Record<string, unknown>): MessageBody {
  requireVersion(record);
  if (record.format !== MESSAGE_FORMAT_MARKDOWN) {
    throw new ContractError('format', `must be "${MESSAGE_FORMAT_MARKDOWN}"`);
  }
  const state = record.state;
  if (state !== 'active' && state !== 'deleted') {
    throw new ContractError('state', 'must be active or deleted');
  }
  const text = record.text;
  if (typeof text !== 'string') throw new ContractError('text', 'must be a string');
  if (charLength(text) > LIMITS.messageText) {
    throw new ContractError('text', `must be at most ${LIMITS.messageText} characters`);
  }
  if (controlPattern.test(text)) throw new ContractError('text', 'must not contain control characters');
  if (state === 'active' && text.trim() === '') {
    throw new ContractError('text', 'must not be empty for an active message');
  }
  if (state === 'deleted' && text !== '') {
    throw new ContractError('text', 'must be empty for a deleted message');
  }
  if (record.broadcast !== undefined && typeof record.broadcast !== 'boolean') {
    throw new ContractError('broadcast', 'must be a boolean');
  }
  if (state === 'deleted' && record.broadcast === true) {
    throw new ContractError('broadcast', 'must be false for a deleted message');
  }
  return {
    schemaVersion: 1,
    format: MESSAGE_FORMAT_MARKDOWN,
    text,
    state,
    ...(record.broadcast === true ? { broadcast: true } : {}),
  };
}

function validateInbox(record: Record<string, unknown>): InboxBody {
  requireVersion(record);
  return { schemaVersion: 1 };
}

function validateNotification(record: Record<string, unknown>): NotificationBody {
  requireVersion(record);
  const kind = record.kind;
  if (kind !== 'mention' && kind !== 'reply' && kind !== 'channel') {
    throw new ContractError('kind', 'must be mention, reply or channel');
  }
  const rawSubject = record.subjectId;
  let subjectId: string | undefined;
  if (rawSubject !== undefined && rawSubject !== '') {
    if (typeof rawSubject !== 'string' || !/^[0-9]{1,64}$/.test(rawSubject)) {
      throw new ContractError('subjectId', 'must be a decimal Comunitis thread ID');
    }
    subjectId = rawSubject;
  }
  if (record.hidden !== undefined && typeof record.hidden !== 'boolean') {
    throw new ContractError('hidden', 'must be a boolean');
  }
  return {
    schemaVersion: 1,
    kind,
    ...(subjectId ? { subjectId } : {}),
    ...(record.hidden === true ? { hidden: true } : {}),
  };
}

const validators: { [K in ContentType]: (record: Record<string, unknown>) => BodyByContentType[K] } = {
  [CONTENT_TYPES.org]: validateOrg,
  [CONTENT_TYPES.directory]: validateDirectory,
  [CONTENT_TYPES.channel]: validateChannel,
  [CONTENT_TYPES.member]: validateMember,
  [CONTENT_TYPES.message]: validateMessage,
  [CONTENT_TYPES.inbox]: validateInbox,
  [CONTENT_TYPES.notification]: validateNotification,
};

export function validateBody<T extends ContentType>(contentType: T, value: unknown): BodyByContentType[T] {
  if (!isContentType(contentType)) throw new UnsupportedContentTypeError(contentType);
  const record = requireRecord(value);
  const validate = validators[contentType] as (r: Record<string, unknown>) => BodyByContentType[T];
  return validate(record);
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function encodeBody<T extends ContentType>(contentType: T, body: BodyByContentType[T]): string {
  const clean = validateBody(contentType, body);
  const raw = JSON.stringify(clean);
  if (byteLength(raw) > LIMITS.bodyBytes) {
    throw new ContractError('body', `encoded body exceeds ${LIMITS.bodyBytes} bytes`);
  }
  return raw;
}

export function decodeBody<T extends ContentType>(contentType: T, raw: string | Uint8Array): BodyByContentType[T] {
  if (!isContentType(contentType)) throw new UnsupportedContentTypeError(contentType);
  const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
  if (byteLength(text) > LIMITS.bodyBytes) {
    throw new ContractError('body', `encoded body exceeds ${LIMITS.bodyBytes} bytes`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new ContractError('body', `invalid JSON: ${(error as Error).message}`);
  }
  return validateBody(contentType, parsed);
}

export function activeMessage(text: string, broadcast = false): MessageBody {
  return validateBody(CONTENT_TYPES.message, {
    schemaVersion: 1,
    format: MESSAGE_FORMAT_MARKDOWN,
    text,
    state: 'active',
    ...(broadcast ? { broadcast: true } : {}),
  });
}

export function deletedMessage(): MessageBody {
  return {
    schemaVersion: 1,
    format: MESSAGE_FORMAT_MARKDOWN,
    text: '',
    state: 'deleted',
  };
}

/** Unique mentioned handles in first-seen order. Mirrors brawn.ExtractMentions. */
export function extractMentions(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(mentionPattern)) {
    const handle = match[1];
    if (handle && !seen.has(handle)) {
      seen.add(handle);
      out.push(handle);
    }
  }
  return out;
}

export function validateChannelMemberFields(role: string, notify: string, joinedAt?: string): {
  role: ChannelRole;
  notify: NotifyLevel;
  joinedAt?: string;
} {
  if (role !== 'member' && role !== 'moderator') {
    throw new ContractError('role', 'must be member or moderator');
  }
  if (notify !== 'all' && notify !== 'mentions' && notify !== 'muted') {
    throw new ContractError('notify', 'must be all, mentions or muted');
  }
  if (joinedAt !== undefined && joinedAt !== '') {
    validateReadMarker(joinedAt);
    return { role, notify, joinedAt };
  }
  return { role, notify };
}

export function validateReadMarker(lastReadAt: string, lastReadThread?: string): void {
  if (!lastReadAt) throw new ContractError('lastReadAt', 'must not be empty');
  const date = new Date(lastReadAt);
  if (Number.isNaN(date.getTime()) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(lastReadAt)) {
    throw new ContractError('lastReadAt', 'must be an RFC 3339 timestamp');
  }
  if (lastReadThread !== undefined && lastReadThread.trim() !== lastReadThread) {
    throw new ContractError('lastReadThread', 'must not have surrounding whitespace');
  }
}

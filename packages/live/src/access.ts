import { KeyManagerClient } from 'comunitis-client';
import type { LiveConnection } from './install';
import { bytesToBase64 } from './keys';

export interface LiveKeyManagerInfo {
  name: string;
  version: string;
  key: string;
  level: number;
  mode: 'key' | 'service';
  approvalPercent: number;
  signupEmail: boolean;
  signupGoogle: boolean;
  inviteEmail: boolean;
  inviteGoogle: boolean;
  inviteKey: boolean;
}

export interface LiveEncryptionFieldInfo {
  objectTypeID: number;
  fieldID: number;
  level: number;
}

export interface LiveAccessSnapshot {
  managers: LiveKeyManagerInfo[];
  encryptedFields: LiveEncryptionFieldInfo[];
}

export interface AccessPolicyInput {
  signupEmail: boolean;
  inviteEmail: boolean;
  magicLinks: boolean;
}

export interface MagicInviteInput {
  community: string;
  /** Opaque Brawn scope returned to the signup page and shown to the admin. */
  scope?: string;
  ttlHours?: number;
}

export interface CreatedMagicInvite {
  id: string;
  expiresAt: number;
  link: string;
  scope: string;
}

export interface EmailInviteInput {
  email: string;
  community: string;
}

export interface LiveInvitationSummary {
  id: string;
  email?: string;
  status: string;
  scope?: string;
  community?: string;
  expiresAt: number;
  createdAt: number;
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value) || 0;
}

function normalizeManager(raw: Record<string, unknown>): LiveKeyManagerInfo {
  const mode = String(raw.mode ?? 'key').toLowerCase() === 'service' ? 'service' : 'key';
  return {
    name: String(raw.name ?? ''),
    version: String(raw.version ?? ''),
    key: String(raw.key ?? ''),
    level: asNumber(raw.level),
    mode,
    approvalPercent: asNumber(raw.approvalPercent ?? raw.approval_percent),
    signupEmail: raw.signupEmail === true || raw.signup_email === true,
    signupGoogle: raw.signupGoogle === true || raw.signup_google === true,
    inviteEmail: raw.inviteEmail === true || raw.invite_email === true,
    inviteGoogle: raw.inviteGoogle === true || raw.invite_google === true,
    inviteKey: raw.inviteKey === true || raw.invite_key === true,
  };
}

/** Load the live key-manager and field-encryption configuration. */
export async function loadLiveAccess(connection: LiveConnection): Promise<LiveAccessSnapshot> {
  const snap = await connection.client.getStructure(connection.comunitiID, true);
  const structure = (snap?.structure ?? {}) as {
    keyManagers?: Array<Record<string, unknown>>;
    objects?: Array<Record<string, unknown>>;
  };
  const managers = (structure.keyManagers ?? []).map(normalizeManager).sort((a, b) => a.level - b.level);
  const encryptedFields: LiveEncryptionFieldInfo[] = [];
  for (const object of structure.objects ?? []) {
    const type = asNumber(object.typeID ?? object.typeId ?? object.id);
    const fields = (object.fields ?? {}) as Record<string, Record<string, unknown>> | Array<Record<string, unknown>>;
    const rows = Array.isArray(fields) ? fields : Object.values(fields);
    for (const field of rows) {
      const level = asNumber(field.encryptionLevel ?? field.encryption_level);
      if (level > 0) {
        encryptedFields.push({
          objectTypeID: type,
          fieldID: asNumber(field.fieldID ?? field.fieldId ?? field.id),
          level,
        });
      }
    }
  }
  return { managers, encryptedFields };
}

/** The manager Brawn uses for level-1 content and access policy. */
export function primaryBrawnManager(snapshot: LiveAccessSnapshot): LiveKeyManagerInfo | undefined {
  return snapshot.managers.find((manager) => manager.level === 1) ?? snapshot.managers[0];
}

/**
 * Persist email signup/invitation and magic-link grants on the configured
 * key-manager identity. The signed request is accepted only when the caller
 * already has Comunitis permission to write the root configuration.
 */
export async function saveAccessPolicy(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
  input: AccessPolicyInput,
): Promise<void> {
  const signup = input.signupEmail ? 'email' : '0';
  const inviteMethods = [input.inviteEmail ? 'email' : '', input.magicLinks ? 'key' : ''].filter(Boolean);
  const invite = inviteMethods.length > 0 ? inviteMethods.join(',') : '0';
  const block = [
    `keymanager.signup: ${manager.name} | ${manager.version} | ${manager.key} | ${signup}`,
    `keymanager.invite: ${manager.name} | ${manager.version} | ${manager.key} | ${invite}`,
  ].join('\n');
  await connection.client.rootObjectWrite(block, {
    comunitiID: connection.comunitiID,
    timeout: 60_000,
  });
}

export function signupPageUrl(): string {
  const url = new URL(window.location.href);
  url.pathname = '/signup';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function base64UrlEncode(value: string): string {
  const bytes = new TextEncoder().encode(value);
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(value: string): string {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Create a public-key magic invitation through the key manager, then wrap the
 * one-time token with the network/comuniti/manager locator in the URL fragment.
 * The web server never sees the token or the network PSK.
 */
export async function createMagicInvite(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
  input: MagicInviteInput,
): Promise<CreatedMagicInvite> {
  const client = await new KeyManagerClient(connection.client, connection.comunitiID).init();
  const scope = input.scope ?? '';
  const created = await client.createKeyInvitation(
    manager.level,
    {
      link: signupPageUrl(),
      community: input.community,
      scope,
      ...(input.ttlHours ? { ttlHours: input.ttlHours } : {}),
    },
    manager.key,
  );
  const url = new URL(created.link);
  const params = new URLSearchParams(url.hash.replace(/^#/, ''));
  params.set('c', connection.comunitiID);
  params.set('k', manager.key);
  params.set('n', base64UrlEncode(JSON.stringify(connection.network)));
  url.hash = params.toString();
  return {
    id: created.invitation.id,
    expiresAt: created.invitation.expires_at,
    link: url.toString(),
    scope,
  };
}

export async function listMagicInvites(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
): Promise<LiveInvitationSummary[]> {
  const client = await new KeyManagerClient(connection.client, connection.comunitiID).init();
  const rows = await client.listKeyInvitations(manager.level, manager.key);
  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    ...(row.scope ? { scope: row.scope } : {}),
    ...(row.community ? { community: row.community } : {}),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));
}

export async function revokeMagicInvite(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
  id: string,
): Promise<void> {
  const client = await new KeyManagerClient(connection.client, connection.comunitiID).init();
  await client.revokeKeyInvitation(manager.level, id, manager.key);
}

/** Create an email-bound, single-use key-manager invitation. */
export async function createEmailInvite(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
  input: EmailInviteInput,
): Promise<LiveInvitationSummary> {
  const client = await new KeyManagerClient(connection.client, connection.comunitiID).init();
  // The key manager appends ?invite=<token> to this URL and emails it. The
  // non-secret network/comuniti/manager locator stays in the fragment, except
  // the PSK also stays fragment-only because it is never sent over HTTP.
  const base = new URL(signupPageUrl());
  const params = new URLSearchParams();
  params.set('c', connection.comunitiID);
  params.set('k', manager.key);
  params.set('n', base64UrlEncode(JSON.stringify(connection.network)));
  base.hash = params.toString();
  const invitation = await client.createInvitation(
    manager.level,
    { email: input.email,
      link: base.toString(),
      community: input.community,
    },
    manager.key,
  );
  return {
    id: invitation.email,
    email: invitation.email,
    status: invitation.status,
    expiresAt: invitation.expires_at,
    createdAt: invitation.created_at,
  };
}

export async function listEmailInvites(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
): Promise<LiveInvitationSummary[]> {
  const client = await new KeyManagerClient(connection.client, connection.comunitiID).init();
  const rows = await client.listInvitations(manager.level, manager.key);
  return rows.map((row) => ({
    id: row.email,
    email: row.email,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));
}

export async function revokeEmailInvite(
  connection: LiveConnection,
  manager: LiveKeyManagerInfo,
  email: string,
): Promise<void> {
  const client = await new KeyManagerClient(connection.client, connection.comunitiID).init();
  await client.revokeInvitation(manager.level, email, manager.key);
}

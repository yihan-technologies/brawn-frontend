import { ComunitisClient } from 'comunitis-client';
import { peerIdFromString } from '@libp2p/peer-id';
import { LiveConnectionError, errorCode, liveErrorMessage } from './errors';
import {
  CONTENT_TYPES,
  LINK_TYPES,
  SCHEMA_VERSION,
  asThreadId,
  validateBody,
  type ChannelBody,
  type MemberBody,
  type OrgBody,
  type ThreadId,
  type ThreadRecord,
} from '@brawn/core';
import {
  BRAWN_REPO,
  BRAWN_VERSION,
  THREADS_CHILD_LINK,
  THREADS_REPO,
  THREADS_VERSION,
  TRUSTED_PACKAGE_KEYS,
} from './constants';
import {
  encodeChannelMemberLinkFields,
  encodeThreadCreateFields,
  encodeWorkspaceMemberLinkFields,
} from './codec';
import { detectLevel1BodyCipher, type BodyCipher } from './encryption';
import { firstAddressPeerId, type LiveNetwork } from './credentials';
import {
  bytesToBase64,
  generateSigningKeyPair,
  parseClientPsk,
  parseSigningKey,
  type SigningKeyPair,
} from './keys';
import {
  directoryId,
  findMemberIdForAccount,
  findOrgRoot,
  loadWorkspaceGraph,
  type WorkspaceGraph,
} from './queries';
import { ComunitisBrawnStore } from './store';

export interface LivePackageStatus {
  canManage?: boolean;
  packages?: Array<{ id: string; version: string }>;
}

export interface BootstrapBrawnInput {
  comunitiID: string;
  signKeyId: bigint;
  accountId: string;
  orgName: string;
  adminDisplayName: string;
  adminHandle?: string;
  accent?: string;
}

export interface BootstrapBrawnResult {
  rootId: ThreadId;
  memberId: ThreadId;
  channelId: ThreadId;
}

export interface LiveConnection {
  client: ComunitisClient;
  network: LiveNetwork;
  keyPair: SigningKeyPair;
  comunitiID: string;
  rootId: ThreadId;
  accountId: string;
  signKeyId: bigint;
  currentMemberId: ThreadId;
  store: ComunitisBrawnStore;
  createdWorkspace: boolean;
}

export interface ConnectLiveInput {
  network: LiveNetwork;
  privateKey: string;
  comunitiID: string;
  rootId?: string;
  /** Used only when the target Comuniti has packages but no Brawn workspace yet. */
  orgName?: string;
  displayName?: string;
  handle?: string;
}

export interface CreateLiveWorkspaceInput {
  network: LiveNetwork;
  orgName: string;
  username: string;
  adminName?: string;
  adminHandle?: string;
  /** Optional existing key. Omit to generate a fresh founder identity. */
  privateKey?: string;
}

export { LiveConnectionError, liveErrorMessage, errorCode } from './errors';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createNetworkClient(
  network: LiveNetwork,
  keyPair: SigningKeyPair,
  comunitiID?: string,
): ComunitisClient {
  const psk = parseClientPsk(network.psk);
  return new ComunitisClient({
    bootstrapAddresses: network.addresses,
    clientDiscoveryKey: network.discoveryKey,
    ...(psk ? { clientPSK: psk } : {}),
    signingKeyPriv: keyPair.privateKey,
    signingKeyPub: keyPair.publicKey,
    ...(comunitiID ?? network.rootComunitiID
      ? { comunitiID: comunitiID ?? network.rootComunitiID }
      : {}),
    requestTimeout: 45_000,
    identityMode: 'ephemeral',
  });
}

// ---------------------------------------------------------------------------
// Packages
// ---------------------------------------------------------------------------

/** Install or update Threads + Brawn in the Comuniti. Returns true if anything was applied. */
export async function ensureBrawnPackages(client: ComunitisClient, comunitiID: string): Promise<boolean> {
  const status = (await client.packageStatus('', {
    comunitiID,
    timeout: 30_000,
  })) as LivePackageStatus;
  const installed = new Map((status.packages ?? []).map((pkg) => [pkg.id, pkg.version]));

  const wanted = [
    { id: 'io.comunitis.threads', repo: THREADS_REPO, version: THREADS_VERSION },
    { id: 'io.comunitis.brawn', repo: BRAWN_REPO, version: BRAWN_VERSION },
  ];

  let applied = false;
  for (const pkg of wanted) {
    if (installed.get(pkg.id) === pkg.version) continue;
    const result = await client.fetchPackage('', pkg.repo, pkg.version, {
      comunitiID,
      trustedPackageKeys: TRUSTED_PACKAGE_KEYS,
      timeout: 90_000,
    });
    await client.packageApply(result.block, { comunitiID, timeout: 60_000 });
    applied = true;
  }
  return applied;
}

// ---------------------------------------------------------------------------
// Thread helpers
// ---------------------------------------------------------------------------

interface WriteContext {
  client: ComunitisClient;
  comunitiID: string;
  signKeyId: bigint;
}

async function createThread<T extends (typeof CONTENT_TYPES)[keyof typeof CONTENT_TYPES]>(
  ctx: WriteContext,
  contentType: T,
  body: unknown,
  options: { visibility?: 'public' | 'private' } = {},
): Promise<ThreadId> {
  validateBody(contentType, body);
  const id = await ctx.client.createObject(
    3000,
    encodeThreadCreateFields(contentType, body, options),
    ctx.signKeyId,
    { comunitiID: ctx.comunitiID, timeout: 60_000 },
  );
  return asThreadId(id.toString());
}

async function createTypedLink(
  ctx: WriteContext,
  linkTypeId: number,
  fromType: number,
  from: bigint,
  toType: number,
  to: bigint,
  fields: Uint8Array = new Uint8Array(),
): Promise<void> {
  await ctx.client.createLink(
    linkTypeId,
    fromType,
    from,
    toType,
    to,
    fields as unknown as Uint8Array<ArrayBuffer>,
    ctx.signKeyId,
    { comunitiID: ctx.comunitiID, timeout: 60_000 },
  );
}

async function createLink(
  ctx: WriteContext,
  linkTypeId: number,
  from: ThreadId,
  to: ThreadId,
  fields: Uint8Array = new Uint8Array(),
): Promise<void> {
  await createTypedLink(ctx, linkTypeId, 3000, BigInt(from), 3000, BigInt(to), fields);
}

function nowIso(): string {
  return new Date().toISOString();
}

function slugifyOrgName(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug.length >= 2 ? slug : 'brawn-workspace';
}

function cleanHandle(raw: string, fallback: string): string {
  let handle = raw.trim().toLowerCase().replace(/^@+/, '');
  handle = handle.replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').replace(/\.{2,}/g, '.').replace(/^[._-]+|[._-]+$/g, '');
  if (handle.length < 2) handle = fallback.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'member';
  if (handle.length < 2) handle = `member${handle || '1'}`;
  return handle.slice(0, 32).replace(/[._-]+$/g, '') || 'member';
}

function uniqueHandle(desired: string, threads: Record<string, ThreadRecord>): string {
  const taken = new Set(
    Object.values(threads)
      .filter((thread) => thread.contentType === CONTENT_TYPES.member)
      .map((thread) => thread.body.handle),
  );
  if (!taken.has(desired)) return desired;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = String(n);
    const candidate = `${desired.slice(0, 32 - suffix.length)}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${desired.slice(0, 24)}${Math.random().toString(36).slice(2, 7)}`;
}

function alphanumeric(value: string, fallback: string, max = 30): string {
  const clean = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (clean || fallback).slice(0, max);
}

/**
 * Create the root org, directories, founder member, notification inbox and a
 * #general channel. Used for a brand new workspace or an empty package-ready
 * Comuniti. The caller's signing key creates every object.
 */
export async function bootstrapBrawnWorkspace(
  client: ComunitisClient,
  input: BootstrapBrawnInput,
): Promise<BootstrapBrawnResult> {
  const ctx: WriteContext = { client, comunitiID: input.comunitiID, signKeyId: input.signKeyId };
  const orgName = input.orgName.trim() || 'Brawn Workspace';
  const displayName = input.adminDisplayName.trim() || 'Workspace admin';
  const handleDesired = cleanHandle(input.adminHandle ?? displayName, `user${input.accountId}`);
  const fallbackName = (input.orgName.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'brawn') + 'workspace';
  const handle = cleanHandle(handleDesired, cleanHandle(fallbackName, 'member'));

  const orgBody: OrgBody = validateBody(CONTENT_TYPES.org, {
    schemaVersion: SCHEMA_VERSION,
    name: orgName,
    slug: slugifyOrgName(orgName),
  });
  const rootId = await createThread(ctx, CONTENT_TYPES.org, orgBody);
  const childLink = async (parent: ThreadId, child: ThreadId) => {
    await createLink(ctx, THREADS_CHILD_LINK, parent, child);
  };

  // Policy bootstrap order matters: bind the founder to the Comunitis account
  // and workspace before creating any child link. The signed Brawn link policy
  // then sees a real owner instead of trusting a client-supplied role.
  const memberBody: MemberBody = validateBody(CONTENT_TYPES.member, {
    schemaVersion: SCHEMA_VERSION,
    handle,
    displayName,
    accountId: input.accountId,
    title: 'Workspace admin',
    ...(input.accent ? { accent: input.accent } : {}),
  });
  const memberId = await createThread(ctx, CONTENT_TYPES.member, memberBody);
  try {
    await createTypedLink(
      ctx,
      LINK_TYPES.memberAccount,
      3000,
      BigInt(memberId),
      2,
      BigInt(input.accountId),
    );
    // Generic Comunitis role binding is the authority. The 5008 member link
    // below remains a migration/display mirror during the dual-read window.
    await ctx.client.rootObjectWrite(
      `package.rolebinding.enable: io.comunitis.brawn | pkg:io.comunitis.brawn:owner | ${input.accountId} | workspace | ${rootId} | ${input.accountId} | 0`,
      { comunitiID: ctx.comunitiID, timeout: 60_000 },
    );
    await createLink(
      ctx,
      LINK_TYPES.workspaceMember,
      memberId,
      rootId,
      encodeWorkspaceMemberLinkFields('owner'),
    );
  } catch (aclError) {
    // Older Brawn releases predate the ACL link types. They use the original
    // static member role and need no grant links; keep them connectable.
    console.warn('[brawn] ACL bootstrap link failed; attempting legacy fallback:', aclError);
  }

  const channelsDir = await createThread(ctx, CONTENT_TYPES.directory, {
    schemaVersion: SCHEMA_VERSION,
    kind: 'channels',
  });
  const membersDir = await createThread(ctx, CONTENT_TYPES.directory, {
    schemaVersion: SCHEMA_VERSION,
    kind: 'members',
  });
  const notificationsDir = await createThread(ctx, CONTENT_TYPES.directory, {
    schemaVersion: SCHEMA_VERSION,
    kind: 'notifications',
  });
  await childLink(rootId, channelsDir);
  await childLink(rootId, membersDir);
  await childLink(rootId, notificationsDir);
  await childLink(membersDir, memberId);

  const inboxId = await createThread(ctx, CONTENT_TYPES.inbox, { schemaVersion: SCHEMA_VERSION });
  await childLink(notificationsDir, inboxId);
  await createLink(ctx, LINK_TYPES.inboxOwner, memberId, inboxId);

  const channelBody: ChannelBody = validateBody(CONTENT_TYPES.channel, {
    schemaVersion: SCHEMA_VERSION,
    name: 'general',
    topic: 'Company-wide updates and conversations',
    purpose: 'What everyone needs to know, and where new people say hello.',
  });
  const channelId = await createThread(ctx, CONTENT_TYPES.channel, channelBody, { visibility: 'public' });
  await createLink(ctx, LINK_TYPES.contentAuthor, channelId, memberId);
  await childLink(channelsDir, channelId);
  await createLink(
    ctx,
    LINK_TYPES.channelMember,
    memberId,
    channelId,
    encodeChannelMemberLinkFields({ role: 'moderator', notify: 'all', joinedAt: nowIso() }),
  );

  return { rootId, memberId, channelId };
}

async function ensureCurrentMember(
  ctx: WriteContext,
  graph: WorkspaceGraph,
  accountId: string,
  options: { displayName?: string; handle?: string },
): Promise<ThreadId> {
  const existing = findMemberIdForAccount(graph.threads, accountId);
  if (existing) return existing;

  const membersDir = directoryId(graph.threads, 'members');
  const notificationsDir = directoryId(graph.threads, 'notifications');
  if (!membersDir || !notificationsDir) {
    throw new LiveConnectionError('This Brawn workspace is missing its member or notifications directory.');
  }
  const desired = cleanHandle(options.handle ?? options.displayName ?? `member${accountId}`, `member${accountId}`);
  const memberBody: MemberBody = validateBody(CONTENT_TYPES.member, {
    schemaVersion: SCHEMA_VERSION,
    handle: uniqueHandle(desired, graph.threads),
    displayName: (options.displayName ?? '').trim() || `Member ${accountId}`,
    accountId,
    title: 'Member',
  });
  const memberId = await createThread(ctx, CONTENT_TYPES.member, memberBody);
  // A returning/self-served account may bind its own profile to its account.
  // Adding the profile to the workspace still requires an owner/admin policy
  // grant (or an invitation), so an uninvited account cannot self-join.
  await createTypedLink(ctx, LINK_TYPES.memberAccount, 3000, BigInt(memberId), 2, BigInt(accountId)).catch(() => undefined);
  await createLink(ctx, THREADS_CHILD_LINK, membersDir, memberId);
  const inboxId = await createThread(ctx, CONTENT_TYPES.inbox, { schemaVersion: SCHEMA_VERSION });
  await createLink(ctx, THREADS_CHILD_LINK, notificationsDir, inboxId);
  await createLink(ctx, LINK_TYPES.inboxOwner, memberId, inboxId);
  return memberId;
}

// ---------------------------------------------------------------------------
// Connect / create orchestration
// ---------------------------------------------------------------------------

async function establishLiveConnection(
  client: ComunitisClient,
  network: LiveNetwork,
  keyPair: SigningKeyPair,
  options: {
    comunitiID: string;
    requestedRootId?: string;
    orgName: string;
    displayName?: string;
    handle?: string;
    createdWorkspace: boolean;
    knownSignKeyId?: bigint;
    knownAccountId?: string;
  },
): Promise<LiveConnection> {
  const cid = options.comunitiID.trim();
  if (!cid) throw new LiveConnectionError('A Comuniti ID is required.');

  let accountId = options.knownAccountId;
  if (!accountId) {
    let info;
    try {
      info = await client.accountInfo({ comunitiID: cid, timeout: 30_000 });
    } catch (error) {
      throw new LiveConnectionError(liveErrorMessage(error), { cause: error, code: errorCode(error) });
    }
    accountId = info.AccountID.toString();
  }
  const signKeyId = options.knownSignKeyId ?? (await client.resolveSignKeyID({ comunitiID: cid, timeout: 30_000 }));
  if (signKeyId === 0n) {
    throw new LiveConnectionError(
      'This signing key is not registered in that Comuniti. Use the key for your workspace account, or create a new workspace.',
    );
  }

  let packagesError: unknown;
  try {
    await ensureBrawnPackages(client, cid);
  } catch (error) {
    packagesError = error;
  }

  let bodyCipher: BodyCipher | undefined;
  try {
    bodyCipher = await detectLevel1BodyCipher(client, cid);
  } catch {
    // A configured-but-unavailable key manager is handled by the load below:
    // encrypted rows fail closed with a specific error; plaintext workspaces open.
    bodyCipher = undefined;
  }
  const graphCtx = {
    client,
    comunitiID: cid,
    signKeyId,
    timeout: 45_000,
    ...(bodyCipher ? { bodyCipher } : {}),
  };

  let graph: WorkspaceGraph;
  try {
    graph = await loadWorkspaceGraph(graphCtx);
  } catch (error) {
    if (packagesError) throw new LiveConnectionError(liveErrorMessage(packagesError), { cause: packagesError });
    throw new LiveConnectionError(liveErrorMessage(error), { cause: error, code: errorCode(error) });
  }

  const ctx: WriteContext = { client, comunitiID: cid, signKeyId };
  let rootId: ThreadId;
  if (graph.orgRoots.length === 0) {
    if (packagesError) {
      throw new LiveConnectionError(
        `Brawn is not installed in this Comuniti and this key could not install it. ${liveErrorMessage(packagesError)}`,
        { cause: packagesError },
      );
    }
    const boot = await bootstrapBrawnWorkspace(client, {
      comunitiID: cid,
      signKeyId,
      accountId,
      orgName: options.orgName || 'Brawn Workspace',
      adminDisplayName: options.displayName || 'Workspace admin',
      ...(options.handle ? { adminHandle: options.handle } : {}),
    });
    rootId = boot.rootId;
    graph = await loadWorkspaceGraph(graphCtx);
  } else {
    rootId = findOrgRoot(graph, options.requestedRootId ? asThreadId(options.requestedRootId) : undefined);
  }

  let currentMemberId = findMemberIdForAccount(graph.threads, accountId);
  if (!currentMemberId) {
    try {
      currentMemberId = await ensureCurrentMember(ctx, graph, accountId, {
        displayName: options.displayName,
        handle: options.handle,
      });
    } catch (error) {
      throw new LiveConnectionError(
        `Signed in, but this account has no Brawn member profile and one could not be created. ${liveErrorMessage(error)}`,
        { cause: error, code: errorCode(error) },
      );
    }
    graph = await loadWorkspaceGraph(graphCtx);
  }

  const store = new ComunitisBrawnStore({
    client,
    comunitiID: cid,
    signKeyId,
    accountId,
    currentMemberId,
    rootId,
    ...(bodyCipher ? { bodyCipher } : {}),
    initialGraph: graph,
  });
  await store.open();
  await store.startRealtime();

  return {
    client,
    network,
    keyPair,
    comunitiID: cid,
    rootId,
    accountId,
    signKeyId,
    currentMemberId,
    store,
    createdWorkspace: options.createdWorkspace,
  };
}

/** Connect to an existing Brawn workspace using a registered Comunitis key. */
export async function connectLiveWorkspace(input: ConnectLiveInput): Promise<LiveConnection> {
  const keyPair = parseSigningKey(input.privateKey);
  const comunitiID = input.comunitiID.trim() || input.network.rootComunitiID || '';
  if (!comunitiID) throw new LiveConnectionError('Enter the Comuniti ID for the Brawn workspace.');
  const client = createNetworkClient(input.network, keyPair, comunitiID);
  try {
    await client.connect();
    await sleep(350);
    return await establishLiveConnection(client, input.network, keyPair, {
      comunitiID,
      requestedRootId: input.rootId?.trim() || undefined,
      orgName: input.orgName?.trim() || 'Brawn Workspace',
      displayName: input.displayName,
      handle: input.handle,
      createdWorkspace: false,
    });
  } catch (error) {
    await client.disconnect().catch(() => undefined);
    if (error instanceof LiveConnectionError) throw error;
    if (errorCode(error) === 1052) {
      throw new LiveConnectionError(liveErrorMessage(error), { cause: error, code: 1052 });
    }
    throw new LiveConnectionError(liveErrorMessage(error), { cause: error, code: errorCode(error) });
  }
}

/**
 * Create a brand new Comuniti on the connected server, install Threads + Brawn,
 * bootstrap the workspace and return a live connection. The server must allow
 * the key to create Comunitis (founder/admin or a dev node); otherwise use
 * Connect with an existing Comuniti.
 */
export async function createLiveWorkspace(input: CreateLiveWorkspaceInput): Promise<LiveConnection> {
  const keyPair = input.privateKey?.trim() ? parseSigningKey(input.privateKey) : generateSigningKeyPair();
  const client = createNetworkClient(input.network, keyPair);
  try {
    await client.connect();
    await sleep(350);

    const targetPeerId = firstAddressPeerId(input.network);
    const suffix = Math.random().toString(36).slice(2, 6);
    const comunitiName = `${alphanumeric(input.orgName, 'brawn', 24)}${suffix}`;
    const username = alphanumeric(input.adminHandle || input.username, 'admin', 30);
    const created = await client.createComuniti(comunitiName, true, username, {
      ...(targetPeerId ? { targetPeer: peerIdFromString(targetPeerId) } : {}),
      timeout: 60_000,
    });
    const cid = created.comunitiID;
    const info = await client.accountInfo({ comunitiID: cid, timeout: 30_000 });
    const accountId = info.AccountID.toString();

    try {
      await ensureBrawnPackages(client, cid);
    } catch (error) {
      throw new LiveConnectionError(liveErrorMessage(error), { cause: error, code: errorCode(error) });
    }

    const orgName = input.orgName.trim() || 'Brawn Workspace';
    const displayName = input.adminName?.trim() || 'Workspace admin';
    const adminHandle = input.adminHandle?.trim() || input.username;
    const boot = await bootstrapBrawnWorkspace(client, {
      comunitiID: cid,
      signKeyId: created.signKeyID,
      accountId,
      orgName,
      adminDisplayName: displayName,
      adminHandle,
    });
    const store = new ComunitisBrawnStore({
      client,
      comunitiID: cid,
      signKeyId: created.signKeyID,
      accountId,
      currentMemberId: boot.memberId,
      rootId: boot.rootId,
    });
    await store.open();
    await store.startRealtime();

    return {
      client,
      network: input.network,
      keyPair,
      comunitiID: cid,
      rootId: boot.rootId,
      accountId,
      signKeyId: created.signKeyID,
      currentMemberId: boot.memberId,
      store,
      createdWorkspace: true,
    };
  } catch (error) {
    await client.disconnect().catch(() => undefined);
    if (error instanceof LiveConnectionError) throw error;
    throw new LiveConnectionError(liveErrorMessage(error), { cause: error, code: errorCode(error) });
  }
}

export async function disconnectLiveConnection(connection: LiveConnection): Promise<void> {
  await connection.store.stop().catch(() => undefined);
  await connection.client.disconnect().catch(() => undefined);
}

/** Build a copyable bundle for a workspace this client just created. */
export function exportLiveConnectionBundle(connection: LiveConnection): string {
  return JSON.stringify(
    {
      type: 'brawn-live-workspace',
      version: 1,
      comunitiID: connection.comunitiID,
      rootId: connection.rootId,
      network: {
        name: connection.network.name,
        networkID: connection.network.networkID,
        rootComunitiID: connection.network.rootComunitiID,
        addresses: connection.network.addresses,
        discoveryKey: connection.network.discoveryKey,
        psk: connection.network.psk,
      },
      privateKey: bytesToBase64(connection.keyPair.privateKey),
      note: 'Contains a private signing key. Store it like a password.',
    },
    null,
    2,
  );
}

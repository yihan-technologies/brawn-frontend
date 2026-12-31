import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { peerIdFromString } from '@libp2p/peer-id';
import {
  CONTENT_TYPES,
  LINK_TYPES,
  SCHEMA_VERSION,
  asThreadId,
  getChannel,
  getChannelMessages,
  getChannels,
  getCurrentMember,
  getNotifications,
  getThread,
  type ThreadId,
} from '@brawn/core';
import {
  connectLiveWorkspace,
  createLiveWorkspace,
  disconnectLiveConnection,
  encodeChannelMemberLinkFields,
  encodeThreadCreateFields,
  ensureBrawnPackages,
  loadWorkspaceGraph,
  type LiveConnection,
  type LiveNetwork,
} from '../src';

const here = fileURLToPath(new URL('.', import.meta.url));
const serverSrc = resolve(here, '../../../../comunitis-root/comunitis');
const canRun = existsSync(serverSrc);
const serverBin = join(tmpdir(), 'brawn-live-testserver');

interface ServerInfo {
  clientPSK: string;
  clientDiscoveryKey: string;
  serverPeerID: string;
  addresses: string[];
  rootComunitiID: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor<T>(fn: () => T | undefined | false, ms = 12_000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await sleep(120);
  }
}

describe.runIf(canRun)('live Comunitis Brawn workspace', () => {
  let proc: ChildProcess | null = null;
  let dataDir = '';
  let info: ServerInfo;
  let network: LiveNetwork;
  let first: LiveConnection;
  let generalId: ThreadId;
  let mayaId: ThreadId;
  let second: LiveConnection | null = null;

  beforeAll(async () => {
    execFileSync('go', ['build', '-o', serverBin, './cmd/testserver'], {
      cwd: serverSrc,
      timeout: 180_000,
      stdio: 'pipe',
    });
    dataDir = mkdtempSync(join(tmpdir(), 'brawn-live-int-'));
    proc = spawn(serverBin, [dataDir], { stdio: ['ignore', 'pipe', 'inherit'] });
    info = await new Promise<ServerInfo>((resolveInfo, reject) => {
      const timer = setTimeout(() => reject(new Error('testserver startup timeout')), 30_000);
      let buf = '';
      proc!.stdout!.on('data', (chunk: Buffer) => {
        buf += chunk.toString();
        const idx = buf.indexOf('SERVER_INFO:');
        if (idx !== -1) {
          clearTimeout(timer);
          resolveInfo(JSON.parse(buf.slice(idx + 12).split('\n')[0]!.trim()) as ServerInfo);
        }
      });
      proc!.on('error', reject);
      proc!.on('exit', (code) => {
        if (code && code !== 0) reject(new Error(`testserver exited ${code}`));
      });
    });
    const ws = info.addresses.filter((a) => a.includes('/ws/'));
    const loopback = ws.filter((a) => a.includes('/ip4/127.0.0.1/'));
    network = {
      addresses: loopback.length ? [...loopback, ...ws.filter((a) => !loopback.includes(a))] : ws,
      discoveryKey: info.clientDiscoveryKey,
      ...(info.clientPSK ? { psk: info.clientPSK } : {}),
      rootComunitiID: info.rootComunitiID,
    };
    first = await createLiveWorkspace({
      network,
      orgName: 'Brawn Integration',
      username: 'founder',
      adminName: 'Ada Lovelace',
      adminHandle: 'ada',
    });
    generalId = getChannels(first.store.getState()).find((c) => c.name === 'general')!.id;
  }, 240_000);

  afterAll(async () => {
    if (second) await disconnectLiveConnection(second).catch(() => undefined);
    if (first) await disconnectLiveConnection(first).catch(() => undefined);
    if (proc) {
      proc.kill('SIGTERM');
      await new Promise<void>((resolveExit) => {
        proc!.once('exit', () => resolveExit());
        setTimeout(resolveExit, 2500);
      });
    }
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });

  it('creates a Comuniti, installs the packages and bootstraps the workspace', () => {
    expect(first.createdWorkspace).toBe(true);
    expect(first.comunitiID).toBeTruthy();
    expect(first.rootId).toBeTruthy();
    const state = first.store.getState();
    expect(getCurrentMember(state)?.handle).toBe('ada');
    const channels = getChannels(state);
    expect(channels.map((c) => c.name)).toContain('general');
    expect(getChannel(state, generalId)?.role).toBe('moderator');
    expect(getChannelMessages(state, generalId)).toEqual([]);
  });

  it('posts a message, likes and unlikes it, then edits it', async () => {
    const store = first.store;
    const messageId = await store.sendMessage({ channelId: generalId, text: 'Hello from live Comunitis.' });
    let messages = getChannelMessages(store.getState(), generalId);
    expect(messages.some((m) => m.id === messageId && m.text === 'Hello from live Comunitis.')).toBe(true);
    expect(messages.find((m) => m.id === messageId)?.author.handle).toBe('ada');

    expect(await store.toggleLike(messageId)).toBe(true);
    expect(getChannelMessages(store.getState(), generalId).find((m) => m.id === messageId)?.likeCount).toBe(1);
    expect(await store.toggleLike(messageId)).toBe(false);
    expect(getChannelMessages(store.getState(), generalId).find((m) => m.id === messageId)?.likeCount).toBe(0);

    // Server entry times can resolve to whole seconds; cross one boundary so
    // the edited flag (createdAt != updatedAt) is deterministic under load.
    await sleep(1100);
    await store.editMessage(messageId, 'Hello from **live** Comunitis, edited.');
    messages = getChannelMessages(store.getState(), generalId);
    const edited = messages.find((m) => m.id === messageId)!;
    expect(edited.text).toContain('edited');

    // Tombstone with a nested reply: reply survives deletion.
    const replyId = await store.sendMessage({ channelId: generalId, parentId: messageId, text: 'First reply' });
    await store.deleteMessage(messageId);
    const thread = getThread(store.getState(), messageId)!;
    expect(thread.deleted).toBe(true);
    expect(thread.replies[0]?.id).toBe(replyId);
  });

  it('creates a second member and keeps their notification inbox private', async () => {
    const store = first.store;
    const cid = first.comunitiID;
    const state0 = store.getState();
    const membersDir = Object.values(state0.threads).find(
      (t) => t.contentType === CONTENT_TYPES.directory && t.body.kind === 'members',
    )!.id;
    const notificationsDir = Object.values(state0.threads).find(
      (t) => t.contentType === CONTENT_TYPES.directory && t.body.kind === 'notifications',
    )!.id;
    const opts = { comunitiID: cid, timeout: 60_000 };

    const addThread = async (contentType: string, body: unknown): Promise<ThreadId> => {
      const id = await first.client.createObject(
        3000,
        encodeThreadCreateFields(contentType as never, body),
        first.signKeyId,
        opts,
      );
      return asThreadId(id.toString());
    };
    const link = async (linkTypeId: number, from: ThreadId, to: ThreadId, fields: Uint8Array = new Uint8Array()) => {
      await first.client.createLink(
        linkTypeId,
        3000,
        BigInt(from),
        3000,
        BigInt(to),
        fields as never,
        first.signKeyId,
        opts,
      );
    };

    mayaId = await addThread(CONTENT_TYPES.member, {
      schemaVersion: SCHEMA_VERSION,
      handle: 'maya',
      displayName: 'Maya Chen',
      accountId: '9001',
      title: 'Product designer',
    });
    await link(3000, membersDir, mayaId);
    const mayaInbox = await addThread(CONTENT_TYPES.inbox, { schemaVersion: SCHEMA_VERSION });
    await link(3000, notificationsDir, mayaInbox);
    await link(LINK_TYPES.inboxOwner, mayaId, mayaInbox);
    await link(
      LINK_TYPES.channelMember,
      mayaId,
      generalId,
      encodeChannelMemberLinkFields({ role: 'member', notify: 'mentions', joinedAt: new Date().toISOString() }),
    );
    await waitFor(() =>
      Object.values(store.getState().threads).some(
        (thread) => thread.contentType === CONTENT_TYPES.member && thread.body.handle === 'maya',
      ),
    );

    // Package role bindings are accepted through the scoped rolebinding-only
    // root-write path and can be revoked without a blanket root permission.
    await first.client.rootObjectWrite(
      `package.rolebinding.enable: io.comunitis.brawn | pkg:io.comunitis.brawn:member | 9001 | workspace | ${first.rootId} | ${first.accountId} | 0`,
      opts,
    );
    await first.client.rootObjectWrite(
      `package.rolebinding.disable: io.comunitis.brawn | pkg:io.comunitis.brawn:member | 9001 | workspace | ${first.rootId}`,
      opts,
    );


    const mentionId = await store.sendMessage({
      channelId: generalId,
      text: 'Welcome @maya, take a look at this.',
    });
    // Maya's inbox is private: Ada's client must not read it even though the
    // mention is present in a shared channel.
    expect(getNotifications(store.getState(), mayaId)).toEqual([]);

    // Editing away the mention must not expose or resurrect Maya's inbox.
    await store.editMessage(mentionId, 'Welcome Maya, no mention link now.');
    expect(getNotifications(store.getState(), mayaId)).toEqual([]);
  });

  it('syncs another connected client through realtime subscriptions', async () => {
    const keyPair = first.keyPair;
    let binary = '';
    for (const b of keyPair.privateKey) binary += String.fromCharCode(b);
    const privateKey = Buffer.from(binary, 'binary').toString('base64');
    second = await connectLiveWorkspace({
      network,
      privateKey,
      comunitiID: first.comunitiID,
      rootId: first.rootId,
    });
    expect(second.store.getState().orgId).toBe(first.rootId);
    const text = `Realtime hello ${Date.now()}`;
    const id = await first.store.sendMessage({ channelId: generalId, text });
    const seen = await waitFor(
      () => getChannelMessages(second!.store.getState(), generalId).find((m) => m.id === id),
      10_000,
    );
    expect(seen.text).toBe(text);
  });

  it('tracks read markers and notification read state', async () => {
    const store = first.store;
    const cid = first.comunitiID;
    const opts = { comunitiID: cid, timeout: 60_000 };
    // A message authored by Maya mentioning Ada gives Ada a notification.
    const messageId = await first.client.createObject(
      3000,
      encodeThreadCreateFields(CONTENT_TYPES.message, {
        schemaVersion: SCHEMA_VERSION,
        format: 'brawn.markdown.1',
        text: 'Hey @ada, can you review the sidebar?',
        state: 'active',
      }),
      first.signKeyId,
      opts,
    );
    const messageTid = asThreadId(messageId.toString());
    const link = async (linkTypeId: number, from: ThreadId, to: ThreadId) => {
      await first.client.createLink(linkTypeId, 3000, BigInt(from), 3000, BigInt(to), new Uint8Array() as never, first.signKeyId, opts);
    };
    await link(3000, generalId, messageTid);
    await link(LINK_TYPES.contentAuthor, messageTid, mayaId);
    await link(LINK_TYPES.mention, messageTid, first.currentMemberId);

    // Direct SDK writes simulate another actor; poll-refresh this store before
    // checking its projection (realtime delivery is covered separately).
    await (store as unknown as { enqueueRefresh: () => Promise<void> }).enqueueRefresh();
    const notice = await waitFor(() => {
      const list = getNotifications(store.getState(), first.currentMemberId);
      return list.find((n) => n.kind === 'mention' && n.subjectId === messageTid);
    });
    expect(notice.read).toBe(false);

    await store.markNotificationRead(notice.id, true);
    expect(getNotifications(store.getState()).find((n) => n.id === notice.id)?.read).toBe(true);
    await store.markNotificationRead(notice.id, false);
    expect(getNotifications(store.getState()).find((n) => n.id === notice.id)?.read).toBe(false);

    await store.markChannelRead(generalId);
    expect(getChannel(store.getState(), generalId)?.unreadCount).toBe(0);
  });

  it('updates the current member profile', async () => {
    const store = first.store;
    await store.updateCurrentMember({
      displayName: 'Ada Byron',
      title: 'Founding engineer',
      status: { text: 'Shipping live', emoji: '🚀' },
    });
    const member = getCurrentMember(store.getState())!;
    expect(member.displayName).toBe('Ada Byron');
    expect(member.status?.text).toBe('Shipping live');
  });

  it('reports package installation as a no-op once installed', async () => {
    const applied = await ensureBrawnPackages(first.client, first.comunitiID);
    expect(applied).toBe(false);
    const graph = await loadWorkspaceGraph({
      client: first.client,
      comunitiID: first.comunitiID,
      signKeyId: first.signKeyId,
    });
    expect(graph.orgRoots).toContain(first.rootId);
    expect(graph.links.some((l) => l.relation === 'channelMember')).toBe(true);
    void peerIdFromString;
  });
});

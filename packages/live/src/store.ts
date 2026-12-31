import type { ComunitisClient } from 'comunitis-client';
import {
  CONTENT_TYPES,
  LINK_TYPES,
  SCHEMA_VERSION,
  activeMessage,
  asThreadId,
  deletedMessage,
  deriveDesiredNotifications,
  extractMentions,
  getWorkspaceRole,
  isWorkspaceRole,
  notificationKey,
  WORKSPACE_ROLES,
  roleCan,
  validateBody,
  validateChannelMemberFields,
  validateReadMarker,
  type BrawnSnapshot,
  type BrawnStore,
  type ChannelBody,
  type ChannelRole,
  type ContentType,
  type CreateChannelInput,
  type LinkRecord,
  type LinkRelation,
  type MemberBody,
  type NotificationBody,
  type NotifyLevel,
  type SendMessageInput,
  type ThreadId,
  type ThreadRecord,
  type UpdateCurrentMemberInput,
  type WorkspaceRole,
} from '@brawn/core';
import {
  BRAWN_LINK_TYPE_IDS,
  THREAD_OBJECT,
  THREADS_CHILD_LINK,
} from './constants';
import {
  encodeBodyUpdateFields,
  encodeChannelMemberLinkFields,
  encodeProtectedBodyUpdateFields,
  encodeProtectedThreadCreateFields,
  encodeReadMarkerLinkFields,
  encodeThreadCreateFields,
  encodeWorkspaceMemberLinkFields,
} from './codec';
import type { BodyCipher } from './encryption';
import { liveErrorMessage } from './errors';
import {
  directoryId,
  loadWorkspaceGraph,
  type WorkspaceGraph,
  type WorkspaceQueryContext,
} from './queries';

export interface LiveStoreOptions {
  client: ComunitisClient;
  comunitiID: string;
  signKeyId: bigint;
  accountId: string;
  currentMemberId: ThreadId;
  rootId: ThreadId;
  /** Required for workspaces using Threads field 4 protected payloads. */
  bodyCipher?: BodyCipher;
  initialGraph?: WorkspaceGraph;
  onError?: (message: string) => void;
}

type MessageThread = ThreadRecord & { contentType: typeof CONTENT_TYPES.message };

/**
 * Comunitis-backed Brawn store. Reads reconstruct the workspace from Threads
 * objects + links; writes translate commands to SDK object/link batches; a
 * subscription triggers debounced, serialized refreshes and the notification
 * projection is reconciled against the live graph.
 */
export class ComunitisBrawnStore implements BrawnStore {
  readonly client: ComunitisClient;
  readonly comunitiID: string;
  readonly signKeyId: bigint;
  readonly accountId: string;
  readonly rootId: ThreadId;
  readonly currentMemberId: ThreadId;

  private state: BrawnSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly bodyCipher?: BodyCipher;
  private readonly onError?: (message: string) => void;
  private refreshChain: Promise<void> = Promise.resolve();
  private subscription: { close: () => Promise<void> } | null = null;
  private realtimeTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  /**
   * Workspace roles changed through the generic package role-binding API this
   * session. Graph snapshots keep display links separate from authority; these
   * entries project the newly authorized roles back into those compatibility
   * links until the full binding catalog is loaded from the server.
   */
  private readonly workspaceRoleProjection = new Map<ThreadId, WorkspaceRole>();

  constructor(options: LiveStoreOptions) {
    this.client = options.client;
    this.comunitiID = options.comunitiID;
    this.signKeyId = options.signKeyId;
    this.accountId = options.accountId;
    this.currentMemberId = options.currentMemberId;
    this.rootId = options.rootId;
    this.bodyCipher = options.bodyCipher;
    this.onError = options.onError;
    this.state = options.initialGraph
      ? this.stateFromGraph(options.initialGraph, 1)
      : this.emptyState(0);
  }

  getState = (): BrawnSnapshot => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Initial full load + notification reconciliation. */
  async open(): Promise<void> {
    await this.enqueueRefresh();
  }

  /** Start live updates. Falls back to polling if a subscription cannot open. */
  async startRealtime(): Promise<void> {
    if (this.subscription || this.stopped) return;
    try {
      this.subscription = await this.client.subscribeUpdates(
        () => this.scheduleRealtimeRefresh(180),
        {
          comunitiID: this.comunitiID,
          timeout: 30_000,
          request: {
            objects: [{ objectTypeID: THREAD_OBJECT }],
            links: [THREADS_CHILD_LINK, ...BRAWN_LINK_TYPE_IDS].map((linkTypeID) => ({ linkTypeID })),
          },
          onGap: () => this.scheduleRealtimeRefresh(0),
        },
      );
    } catch (error) {
      this.reportError(`Live updates unavailable; falling back to polling. ${liveErrorMessage(error)}`);
      this.startPollingFallback();
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.realtimeTimer) {
      clearTimeout(this.realtimeTimer);
      this.realtimeTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    const sub = this.subscription;
    this.subscription = null;
    if (sub) await sub.close().catch(() => undefined);
    await this.refreshChain.catch(() => undefined);
  }

  // -------------------------------------------------------------------------
  // BrawnStore commands
  // -------------------------------------------------------------------------

  createChannel(input: CreateChannelInput): Promise<ThreadId> {
    return this.run(async () => {
      const name = input.name.trim().toLowerCase();
      const body: ChannelBody = validateBody(CONTENT_TYPES.channel, {
        schemaVersion: SCHEMA_VERSION,
        name,
        ...(input.topic?.trim() ? { topic: input.topic.trim() } : {}),
        ...(input.purpose?.trim() ? { purpose: input.purpose.trim() } : {}),
      });
      if (Object.values(this.state.threads).some((t) => t.contentType === CONTENT_TYPES.channel && t.body.name === body.name)) {
        throw new Error(`#${name} already exists in this workspace.`);
      }
      const channelsDir = directoryId(this.state.threads, 'channels');
      if (!channelsDir) throw new Error('This workspace has no channels directory.');
      const createdAt = new Date().toISOString();
      const channelId = await this.createThread(CONTENT_TYPES.channel, body, { visibility: 'public' });
      // Author first: the Brawn link policy only allows a newly created channel
      // to be attached to the workspace once its creator is recorded.
      await this.createRelation('contentAuthor', channelId, this.currentMemberId);
      await this.createChild(channelsDir, channelId);
      await this.createRelation(
        'channelMember',
        this.currentMemberId,
        channelId,
        encodeChannelMemberLinkFields({ role: 'moderator', notify: 'all', joinedAt: createdAt }),
      );
      await this.enqueueRefresh();
      return channelId;
    });
  }

  updateChannel(
    channelId: ThreadId,
    patch: Partial<Pick<ChannelBody, 'name' | 'topic' | 'purpose'>>,
  ): Promise<void> {
    return this.run(async () => {
      const channel = this.requireChannel(channelId);
      const membership = this.membership(channelId);
      if (membership?.fields?.role !== 'moderator') {
        throw new Error('Only a channel moderator can change channel settings.');
      }
      const nextName = patch.name !== undefined ? patch.name.trim().toLowerCase() : channel.body.name;
      const nextBody: ChannelBody = validateBody(CONTENT_TYPES.channel, {
        ...channel.body,
        ...(patch.name !== undefined ? { name: nextName } : {}),
        ...(patch.topic !== undefined ? { topic: patch.topic.trim() } : {}),
        ...(patch.purpose !== undefined ? { purpose: patch.purpose.trim() } : {}),
      });
      if (nextBody.name !== channel.body.name) {
        const taken = Object.values(this.state.threads).some(
          (t) => t.contentType === CONTENT_TYPES.channel && t.id !== channelId && t.body.name === nextBody.name,
        );
        if (taken) throw new Error(`#${nextBody.name} already exists in this workspace.`);
      }
      await this.updateBody(CONTENT_TYPES.channel, channelId, nextBody);
      await this.enqueueRefresh();
    });
  }

  joinChannel(channelId: ThreadId): Promise<void> {
    return this.run(async () => {
      const channel = this.requireChannel(channelId);
      if (channel.body.archived) throw new Error(`#${channel.body.name} is archived.`);
      if (this.membership(channelId)) return;
      const joinedAt = new Date().toISOString();
      await this.createRelation(
        'channelMember',
        this.currentMemberId,
        channelId,
        encodeChannelMemberLinkFields({ role: 'member', notify: 'mentions', joinedAt }),
      );
      const timeline = this.topLevelMessages(channelId);
      const last = timeline[timeline.length - 1];
      if (last) {
        await this.createRelation(
          'readMarker',
          this.currentMemberId,
          channelId,
          encodeReadMarkerLinkFields({ lastReadAt: last.createdAt, lastReadThread: last.id }),
        );
      }
      await this.enqueueRefresh();
    });
  }

  leaveChannel(channelId: ThreadId): Promise<void> {
    return this.run(async () => {
      const channel = this.requireChannel(channelId);
      const mine = this.membership(channelId);
      if (!mine) return;
      if (mine.fields?.role === 'moderator') {
        const others = this.memberLinks(channelId).filter((link) => link.from !== this.currentMemberId);
        const otherMods = others.filter((link) => link.fields?.role === 'moderator');
        if (others.length > 0 && otherMods.length === 0) {
          throw new Error(`Promote another moderator of #${channel.body.name} before leaving.`);
        }
      }
      await this.deleteLinkRecord(mine);
      const marker = this.linksOf('readMarker').find(
        (link) => link.from === this.currentMemberId && link.to === channelId,
      );
      if (marker) await this.deleteLinkRecord(marker);
      await this.enqueueRefresh();
    });
  }

  setChannelNotification(channelId: ThreadId, notify: NotifyLevel): Promise<void> {
    return this.run(async () => {
      this.requireChannel(channelId);
      const mine = this.membership(channelId);
      if (!mine) throw new Error('Join the channel before changing its notification setting.');
      if (mine.fields?.notify === notify) return;
      const role = (mine.fields?.role ?? 'member') as ChannelRole;
      const joinedAt = mine.fields?.joinedAt ?? mine.createdAt;
      validateChannelMemberFields(role, notify, joinedAt);
      await this.deleteLinkRecord(mine);
      await this.createRelation(
        'channelMember',
        this.currentMemberId,
        channelId,
        encodeChannelMemberLinkFields({ role, notify, joinedAt }),
      );
      await this.enqueueRefresh();
    });
  }

  sendMessage(input: SendMessageInput): Promise<ThreadId> {
    return this.run(async () => {
      const channel = this.requireChannel(input.channelId);
      if (channel.body.archived) throw new Error(`#${channel.body.name} is archived.`);
      if (!this.membership(input.channelId)) {
        throw new Error('Join the channel to take part in the conversation.');
      }
      const body = activeMessage(input.text, Boolean(input.broadcast));
      let parentId: ThreadId = channel.id;
      if (input.parentId) {
        const parent = this.state.threads[input.parentId];
        if (!parent || parent.contentType !== CONTENT_TYPES.message) {
          throw new Error('The thread you are replying to no longer exists.');
        }
        if (parent.body.state !== 'active') throw new Error('Replies are closed on a deleted message.');
        if (this.channelIdOf(parent.id) !== channel.id) {
          throw new Error('A reply must stay in the same channel as its parent message.');
        }
        parentId = parent.id;
      }
      const messageId = await this.createThread(CONTENT_TYPES.message, body);
      // Author before parent: the link policy checks authorship when attaching
      // a message to a channel or another message.
      await this.createRelation('contentAuthor', messageId, this.currentMemberId);
      await this.createChild(parentId, messageId);
      await this.createMentionLinks(messageId, body.text);
      await this.enqueueRefresh();
      return messageId;
    });
  }

  editMessage(messageId: ThreadId, text: string): Promise<void> {
    return this.run(async () => {
      const message = this.requireMessage(messageId);
      if (message.body.state !== 'active') throw new Error('Deleted messages cannot be edited.');
      if (this.authorId(messageId) !== this.currentMemberId) {
        throw new Error('You can only edit your own messages.');
      }
      const body = activeMessage(text, message.body.broadcast === true);
      await this.updateBody(CONTENT_TYPES.message, messageId, body);
      for (const link of this.linksOf('mention').filter((l) => l.from === messageId)) {
        await this.deleteLinkRecord(link);
      }
      await this.createMentionLinks(messageId, body.text);
      await this.enqueueRefresh();
    });
  }

  deleteMessage(messageId: ThreadId): Promise<void> {
    return this.run(async () => {
      const message = this.requireMessage(messageId);
      if (message.body.state === 'deleted') return;
      if (this.authorId(messageId) !== this.currentMemberId) {
        throw new Error('You can only delete your own messages.');
      }
      // Tombstone first so the node stays in the tree for nested replies.
      await this.updateBody(CONTENT_TYPES.message, messageId, deletedMessage());
      for (const link of this.state.links.filter(
        (l) => (l.relation === 'like' && l.to === messageId) || (l.relation === 'mention' && l.from === messageId),
      )) {
        await this.deleteLinkRecord(link);
      }
      await this.enqueueRefresh();
    });
  }

  toggleLike(messageId: ThreadId): Promise<boolean> {
    return this.run(async () => {
      const message = this.requireMessage(messageId);
      if (message.body.state !== 'active') throw new Error('Deleted messages cannot be liked.');
      const channel = this.channelIdOf(messageId);
      if (!channel || !this.membership(channel)) {
        throw new Error('Join the channel to like messages.');
      }
      const existing = this.linksOf('like').find(
        (link) => link.from === this.currentMemberId && link.to === messageId,
      );
      if (existing) {
        await this.deleteLinkRecord(existing);
        await this.enqueueRefresh();
        return false;
      }
      await this.createRelation('like', this.currentMemberId, messageId);
      await this.enqueueRefresh();
      return true;
    });
  }

  markChannelRead(channelId: ThreadId): Promise<void> {
    return this.run(async () => {
      this.requireChannel(channelId);
      if (!this.membership(channelId)) return;
      const timeline = this.topLevelMessages(channelId);
      const last = timeline[timeline.length - 1];
      const fields = last
        ? { lastReadAt: last.createdAt, lastReadThread: last.id }
        : { lastReadAt: new Date().toISOString() };
      validateReadMarker(fields.lastReadAt, fields.lastReadThread);
      const existing = this.linksOf('readMarker').find(
        (link) => link.from === this.currentMemberId && link.to === channelId,
      );
      if (
        existing &&
        existing.fields?.lastReadAt === fields.lastReadAt &&
        existing.fields?.lastReadThread === fields.lastReadThread
      ) {
        return;
      }
      if (existing) await this.deleteLinkRecord(existing);
      await this.createRelation(
        'readMarker',
        this.currentMemberId,
        channelId,
        encodeReadMarkerLinkFields(fields),
      );
      await this.enqueueRefresh();
    });
  }

  markNotificationRead(notificationId: ThreadId, read = true): Promise<void> {
    return this.run(async () => {
      const notification = this.state.threads[notificationId];
      if (!notification || notification.contentType !== CONTENT_TYPES.notification) {
        throw new Error('Notification not found.');
      }
      const inboxId = notification.parentId;
      const owner = this.linksOf('inboxOwner').find((link) => link.to === inboxId)?.from;
      if (!inboxId || owner !== this.currentMemberId) {
        throw new Error('You can only change your own notifications.');
      }
      const existing = this.linksOf('notificationRead').find(
        (link) => link.from === this.currentMemberId && link.to === notificationId,
      );
      if (read && !existing) {
        await this.createRelation('notificationRead', this.currentMemberId, notificationId);
      } else if (!read && existing) {
        await this.deleteLinkRecord(existing);
      } else {
        return;
      }
      await this.enqueueRefresh();
    });
  }

  updateCurrentMember(patch: UpdateCurrentMemberInput): Promise<void> {
    return this.run(async () => {
      const thread = this.requireMemberThread(this.currentMemberId);
      const merged = {
        ...thread.body,
        ...(patch.handle !== undefined ? { handle: patch.handle.trim().toLowerCase() } : {}),
        ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
        ...(patch.bio !== undefined ? { bio: patch.bio.trim() } : {}),
        ...(patch.pronouns !== undefined ? { pronouns: patch.pronouns.trim() } : {}),
        ...(patch.accent !== undefined ? { accent: patch.accent } : {}),
      } as MemberBody;
      if (patch.status === null) delete merged.status;
      else if (patch.status !== undefined) merged.status = patch.status;
      const body = validateBody(CONTENT_TYPES.member, merged);
      if (body.handle !== thread.body.handle) {
        const taken = Object.values(this.state.threads).some(
          (candidate) =>
            candidate.contentType === CONTENT_TYPES.member &&
            candidate.id !== thread.id &&
            candidate.body.handle === body.handle,
        );
        if (taken) throw new Error(`@${body.handle} is already taken.`);
      }
      await this.updateBody(CONTENT_TYPES.member, thread.id, body);
      await this.enqueueRefresh();
    });
  }

  setWorkspaceRole(memberId: ThreadId, role: WorkspaceRole): Promise<void> {
    return this.run(async () => {
      if (!isWorkspaceRole(role)) throw new Error('Unknown workspace role.');
      const target = this.state.threads[memberId];
      if (!target || target.contentType !== CONTENT_TYPES.member) {
        throw new Error('That member no longer exists.');
      }
      const actorRole = getWorkspaceRole(this.state, this.currentMemberId);
      const targetRole = getWorkspaceRole(this.state, memberId);
      const adminMayChange = actorRole === 'admin' && (role === 'member' || role === 'guest') && targetRole !== 'owner' && targetRole !== 'admin';
      if (!roleCan(actorRole, 'manage_roles') && !adminMayChange) {
        throw new Error('Only a workspace owner can change admin or owner roles.');
      }
      if (actorRole === 'admin' && (targetRole === 'owner' || targetRole === 'admin' || role === 'owner' || role === 'admin')) {
        throw new Error('Only a workspace owner can promote or change an admin or owner.');
      }
      if (targetRole === 'owner' && role !== 'owner') {
        const owners = Object.values(this.state.threads).filter(
          (thread) => thread.contentType === CONTENT_TYPES.member && getWorkspaceRole(this.state, thread.id) === 'owner',
        );
        if (owners.length <= 1) throw new Error('A workspace must keep at least one owner.');
      }
      // Workspace authority is now a generic Comunitis package role binding.
      // Remove other workspace roles for this account and install the desired
      // one atomically in the same rolebinding-only root block. The signed
      // Brawn link policy checks the caller's grant authority server-side.
      const accountId = target.body.accountId;
      if (!/^\d+$/.test(accountId)) throw new Error('This member is not bound to a numeric Comunitis account.');
      const packageId = 'io.comunitis.brawn';
      const lines: string[] = [];
      for (const candidate of WORKSPACE_ROLES) {
        const fullRole = `pkg:${packageId}:${candidate}`;
        if (candidate !== role) {
          lines.push(`package.rolebinding.disable: ${packageId} | ${fullRole} | ${accountId} | workspace | ${this.rootId}`);
        }
      }
      lines.push(
        `package.rolebinding.enable: ${packageId} | pkg:${packageId}:${role} | ${accountId} | workspace | ${this.rootId} | ${this.accountId} | 0`,
      );
      await this.client.rootObjectWrite(lines.join('\n'), this.req);
      this.workspaceRoleProjection.set(memberId, role);

      // Migration dual-write: keep the legacy member link as display/legacy
      // compatibility. Expressions give the binding precedence over this link.
      // Refresh by deleting the old edge first; a same-pair field update can
      // leave the from-side cache stale in current graph queries.
      const legacy = this.state.links.find(
        (link) => link.relation === 'workspaceMember' && link.from === memberId,
      );
      if (legacy) await this.deleteLinkRecord(legacy);
      await this.createRelation(
        'workspaceMember',
        memberId,
        this.rootId,
        encodeWorkspaceMemberLinkFields(role),
      );
      await this.enqueueRefresh();
    });
  }

  // -------------------------------------------------------------------------
  // Refresh + notification projection
  // -------------------------------------------------------------------------

  private enqueueRefresh(): Promise<void> {
    const run = this.refreshChain.then(() => this.refreshNow());
    this.refreshChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async refreshNow(): Promise<void> {
    const graph = await loadWorkspaceGraph(this.ctx);
    if (!graph.threads[this.rootId]) {
      throw new Error('The Brawn workspace root is no longer readable in this Comuniti.');
    }
    let state = this.stateFromGraph(graph, this.state.revision + 1);
    this.state = state;
    const changed = await this.materializeNotifications(state);
    if (changed) {
      const nextGraph = await loadWorkspaceGraph(this.ctx);
      state = this.stateFromGraph(nextGraph, state.revision + 1);
    }
    this.state = state;
    this.emit();
  }

  private stateFromGraph(graph: WorkspaceGraph, revision: number): BrawnSnapshot {
    const links = [...graph.links.filter((link) => link.relation !== 'workspaceMember')];
    for (const [memberId, role] of this.workspaceRoleProjection) {
      if (!graph.threads[memberId]) continue;
      links.push({
        id: `workspaceMember:${memberId}:${this.rootId}`,
        relation: 'workspaceMember',
        from: memberId,
        to: this.rootId,
        fields: { role },
        createdAt: graph.threads[memberId]!.createdAt,
      });
    }
    return {
      version: 1,
      orgId: this.rootId,
      currentMemberId: this.currentMemberId,
      threads: graph.threads,
      links,
      revision,
    };
  }

  private emptyState(revision: number): BrawnSnapshot {
    return {
      version: 1,
      orgId: this.rootId,
      currentMemberId: this.currentMemberId,
      threads: {},
      links: [],
      revision,
    };
  }

  /**
   * Create missing notification threads and hide stale ones by deleting their
   * subject link. Existing notifications are matched by (recipient, subject,
   * kind), so this is idempotent and safe to run on every refresh.
   */
  private async materializeNotifications(state: BrawnSnapshot): Promise<boolean> {
    const desired = deriveDesiredNotifications({ threads: state.threads, links: state.links });
    const ownerByInbox = new Map<string, ThreadId>();
    for (const link of state.links) {
      if (link.relation === 'inboxOwner') ownerByInbox.set(link.to, link.from);
    }
    const subjectByNotification = new Map<string, LinkRecord>();
    for (const link of state.links) {
      if (link.relation === 'notificationSubject') subjectByNotification.set(link.from, link);
    }
    const existingByKey = new Map<string, ThreadId[]>();
    const hiddenById = new Map<ThreadId, boolean>();
    for (const thread of Object.values(state.threads)) {
      if (thread.contentType !== CONTENT_TYPES.notification) continue;
      const inboxId = thread.parentId;
      const owner = inboxId ? ownerByInbox.get(inboxId) : undefined;
      // The body carries subjectId as a fallback: a notification's outgoing
      // subject link may be missing from a graph query after link writes on the
      // notification (e.g. read/unread), while the immutable body stays reliable.
      const subjectLink = subjectByNotification.get(thread.id);
      const subjectId = subjectLink?.to ?? (thread.body.subjectId ? asThreadId(thread.body.subjectId) : undefined);
      if (!owner || !subjectId) continue;
      const key = notificationKey(owner, subjectId, thread.body.kind);
      const list = existingByKey.get(key) ?? [];
      list.push(thread.id);
      existingByKey.set(key, list);
      hiddenById.set(thread.id, thread.body.hidden === true);
    }

    let changed = false;
    const keep = new Set<ThreadId>();
    for (const item of desired) {
      const candidates = existingByKey.get(item.key)?.filter((id) => !keep.has(id)) ?? [];
      const reusable = candidates[0];
      if (reusable) {
        keep.add(reusable);
        if (hiddenById.get(reusable)) {
          await this.updateBody(CONTENT_TYPES.notification, reusable, {
            schemaVersion: SCHEMA_VERSION,
            kind: item.kind,
            subjectId: item.subjectId,
          });
          changed = true;
        }
        continue;
      }
      await this.createNotificationThread(item.inboxId, item.subjectId, item.kind);
      changed = true;
    }

    // Stale entries are hidden through the notification body rather than by
    // deleting their subject link. This keeps the projection idempotent and
    // avoids mutating links on notification objects.
    for (const thread of Object.values(state.threads)) {
      if (thread.contentType !== CONTENT_TYPES.notification || keep.has(thread.id)) continue;
      if (hiddenById.get(thread.id)) continue;
      await this.updateBody(CONTENT_TYPES.notification, thread.id, {
        schemaVersion: SCHEMA_VERSION,
        kind: thread.body.kind,
        ...(thread.body.subjectId ? { subjectId: thread.body.subjectId } : {}),
        hidden: true,
      });
      changed = true;
    }
    return changed;
  }

  private async createNotificationThread(
    inboxId: ThreadId,
    subjectId: ThreadId,
    kind: NotificationBody['kind'],
  ): Promise<void> {
    const body: NotificationBody = validateBody(CONTENT_TYPES.notification, {
      schemaVersion: SCHEMA_VERSION,
      kind,
      subjectId,
    });
    const id = await this.createThread(CONTENT_TYPES.notification, body);
    await this.createChild(inboxId, id);
    await this.createRelation('notificationSubject', id, subjectId);
  }

  // -------------------------------------------------------------------------
  // Low-level writes
  // -------------------------------------------------------------------------

  private get ctx(): WorkspaceQueryContext {
    return {
      client: this.client,
      comunitiID: this.comunitiID,
      signKeyId: this.signKeyId,
      timeout: 45_000,
      ...(this.bodyCipher ? { bodyCipher: this.bodyCipher } : {}),
    };
  }

  private get req(): { comunitiID: string; timeout: number } {
    return { comunitiID: this.comunitiID, timeout: 45_000 };
  }

  private async encryptedWriteReq(): Promise<{
    comunitiID: string;
    timeout: number;
    encryptionAssertion?: string;
  }> {
    if (!this.bodyCipher) return this.req;
    return { ...this.req, ...(await this.bodyCipher.writeOptions()) };
  }

  private async createThread(
    contentType: ContentType,
    body: unknown,
    options: { visibility?: 'public' | 'private' } = {},
  ): Promise<ThreadId> {
    const fields = this.bodyCipher
      ? await encodeProtectedThreadCreateFields(contentType, body, this.bodyCipher, options)
      : encodeThreadCreateFields(contentType, body, options);
    const id = await this.client.createObject(
      3000,
      fields,
      this.signKeyId,
      await this.encryptedWriteReq(),
    );
    return asThreadId(id.toString());
  }

  private async updateBody(contentType: ContentType, objectId: ThreadId, body: unknown): Promise<void> {
    const fields = this.bodyCipher
      ? await encodeProtectedBodyUpdateFields(contentType, body, this.bodyCipher)
      : encodeBodyUpdateFields(contentType, body);
    await this.client.updateObject(
      3000,
      BigInt(objectId),
      fields,
      this.signKeyId,
      await this.encryptedWriteReq(),
    );
  }

  private async createChild(parentId: ThreadId, childId: ThreadId): Promise<void> {
    await this.client.createLink(
      THREADS_CHILD_LINK,
      3000,
      BigInt(parentId),
      3000,
      BigInt(childId),
      new Uint8Array(),
      this.signKeyId,
      this.req,
    );
  }

  private async createRelation(
    relation: LinkRelation,
    from: ThreadId,
    to: ThreadId,
    fields: Uint8Array = new Uint8Array(),
  ): Promise<void> {
    await this.client.createLink(
      LINK_TYPES[relation],
      3000,
      BigInt(from),
      3000,
      BigInt(to),
      fields as unknown as Uint8Array<ArrayBuffer>,
      this.signKeyId,
      this.req,
    );
  }

  private async deleteLinkRecord(link: LinkRecord): Promise<void> {
    // A soft-delete marker gives the target side a Deleted=true row, which is
    // enough for incoming-link loading to ignore the edge.
    await this.client.softDeleteLink(
      LINK_TYPES[link.relation],
      3000,
      BigInt(link.from),
      3000,
      BigInt(link.to),
      this.signKeyId,
      this.req,
    );
  }

  private async createMentionLinks(messageId: ThreadId, text: string): Promise<void> {
    const handles = new Set(extractMentions(text));
    if (handles.size === 0) return;
    for (const thread of Object.values(this.state.threads)) {
      if (thread.contentType !== CONTENT_TYPES.member) continue;
      if (!handles.has(thread.body.handle)) continue;
      await this.createRelation('mention', messageId, thread.id);
    }
  }

  // -------------------------------------------------------------------------
  // Lookups
  // -------------------------------------------------------------------------

  private linksOf(relation: LinkRelation): LinkRecord[] {
    return this.state.links.filter((link) => link.relation === relation);
  }

  private membership(channelId: ThreadId): LinkRecord | undefined {
    return this.linksOf('channelMember').find(
      (link) => link.from === this.currentMemberId && link.to === channelId,
    );
  }

  private memberLinks(channelId: ThreadId): LinkRecord[] {
    return this.linksOf('channelMember').filter((link) => link.to === channelId);
  }

  private authorId(threadId: ThreadId): ThreadId | undefined {
    return this.linksOf('contentAuthor').find((link) => link.from === threadId)?.to;
  }

  private channelIdOf(threadId: ThreadId): ThreadId | undefined {
    let cursor: ThreadRecord | undefined = this.state.threads[threadId];
    const seen = new Set<string>();
    while (cursor) {
      if (cursor.contentType === CONTENT_TYPES.channel) return cursor.id;
      if (!cursor.parentId || seen.has(cursor.parentId)) return undefined;
      seen.add(cursor.parentId);
      cursor = this.state.threads[cursor.parentId];
    }
    return undefined;
  }

  private topLevelMessages(channelId: ThreadId): MessageThread[] {
    return Object.values(this.state.threads)
      .filter(
        (thread): thread is MessageThread =>
          thread.contentType === CONTENT_TYPES.message && thread.parentId === channelId,
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }

  private requireChannel(channelId: ThreadId): ThreadRecord & { contentType: typeof CONTENT_TYPES.channel } {
    const thread = this.state.threads[channelId];
    if (!thread || thread.contentType !== CONTENT_TYPES.channel) throw new Error('Channel not found.');
    return thread;
  }

  private requireMessage(messageId: ThreadId): MessageThread {
    const thread = this.state.threads[messageId];
    if (!thread || thread.contentType !== CONTENT_TYPES.message) throw new Error('Message not found.');
    return thread;
  }

  private requireMemberThread(memberId: ThreadId): ThreadRecord & { contentType: typeof CONTENT_TYPES.member } {
    const thread = this.state.threads[memberId];
    if (!thread || thread.contentType !== CONTENT_TYPES.member) throw new Error('Member not found.');
    return thread;
  }

  // -------------------------------------------------------------------------
  // Realtime / errors
  // -------------------------------------------------------------------------

  private scheduleRealtimeRefresh(delayMs: number): void {
    if (this.stopped) return;
    if (this.realtimeTimer) clearTimeout(this.realtimeTimer);
    this.realtimeTimer = setTimeout(() => {
      this.realtimeTimer = null;
      void this.enqueueRefresh().catch((error) => this.reportError(liveErrorMessage(error)));
    }, delayMs);
  }

  private startPollingFallback(): void {
    if (this.pollTimer || this.stopped) return;
    this.pollTimer = setInterval(() => {
      void this.enqueueRefresh().catch((error) => this.reportError(liveErrorMessage(error)));
    }, 8_000);
  }

  private reportError(message: string): void {
    this.onError?.(message);
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw new Error(liveErrorMessage(error));
    }
  }
}

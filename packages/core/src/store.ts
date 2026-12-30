import {
  CONTENT_TYPES,
  SCHEMA_VERSION,
  type LinkRelation,
  type NotifyLevel,
  type WorkspaceRole,
} from './constants';
import { isWorkspaceRole, roleCan } from './permissions';
import {
  activeMessage,
  deletedMessage,
  encodeBody,
  extractMentions,
  validateBody,
  validateChannelMemberFields,
  validateReadMarker,
  type ChannelBody,
  type MemberBody,
  type MemberStatus,
  type NotificationBody,
} from './contract';
import {
  asThreadId,
  type BrawnSnapshot,
  type LinkRecord,
  type ThreadId,
  type ThreadRecord,
  type WorkspaceSnapshot,
} from './models';
import { deriveDesiredNotifications, notificationKey } from './notifications';
import { createSeedSnapshot, seedIds } from './seed';

type Draft = Pick<WorkspaceSnapshot, 'threads' | 'links'>;

export interface CreateChannelInput {
  name: string;
  topic?: string;
  purpose?: string;
}

export interface UpdateCurrentMemberInput {
  handle?: string;
  displayName?: string;
  title?: string;
  bio?: string;
  pronouns?: string;
  accent?: string;
  status?: MemberStatus | null;
}

export interface SendMessageInput {
  channelId: ThreadId;
  /** A message thread in the same channel. Supplying it creates a nested reply. */
  parentId?: ThreadId;
  text: string;
  broadcast?: boolean;
}

export interface DemoStoreOptions {
  initialSnapshot?: BrawnSnapshot;
  now?: () => number;
  idFactory?: (prefix: string) => string;
  persist?: (snapshot: BrawnSnapshot) => void;
  broadcast?: (snapshot: BrawnSnapshot) => void;
}

export type MaybePromise<T> = T | Promise<T>;

/**
 * Headless command surface used by every Brawn client. The demo store is the
 * local-first reference implementation; ComunitisBrawnStore implements the same
 * methods over the live SDK. Writes may resolve synchronously (demo) or
 * asynchronously (live), so callers should await them.
 */
export interface BrawnStore {
  subscribe(listener: () => void): () => void;
  getState(): BrawnSnapshot;

  createChannel(input: CreateChannelInput): MaybePromise<ThreadId>;
  updateChannel(
    channelId: ThreadId,
    patch: Partial<Pick<ChannelBody, 'name' | 'topic' | 'purpose'>>,
  ): MaybePromise<void>;
  joinChannel(channelId: ThreadId): MaybePromise<void>;
  leaveChannel(channelId: ThreadId): MaybePromise<void>;
  setChannelNotification(channelId: ThreadId, notify: NotifyLevel): MaybePromise<void>;

  sendMessage(input: SendMessageInput): MaybePromise<ThreadId>;
  editMessage(messageId: ThreadId, text: string): MaybePromise<void>;
  deleteMessage(messageId: ThreadId): MaybePromise<void>;
  toggleLike(messageId: ThreadId): MaybePromise<boolean>;

  markChannelRead(channelId: ThreadId): MaybePromise<void>;
  markNotificationRead(notificationId: ThreadId, read?: boolean): MaybePromise<void>;

  updateCurrentMember(patch: UpdateCurrentMemberInput): MaybePromise<void>;

  /** Grant or change a member's Slack-style workspace role. */
  setWorkspaceRole(memberId: ThreadId, role: WorkspaceRole): MaybePromise<void>;

  /** Optional teardown (live subscriptions). */
  stop?(): Promise<void>;
  /** Present only on the local-first demo store. */
  resetDemo?(): MaybePromise<void>;
}

/**
 * Local-first reference store with a seedable workspace and optional persistence
 * hooks. All writes go through the same commands a future live store exposes.
 */
export class DemoBrawnStore implements BrawnStore {
  private state: BrawnSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly idFactory: (prefix: string) => string;
  private readonly options: DemoStoreOptions;

  constructor(options: DemoStoreOptions = {}) {
    this.options = options;
    this.now = options.now ?? (() => Date.now());
    this.idFactory =
      options.idFactory ??
      ((prefix) =>
        `${prefix}_${globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 16) ?? Math.random().toString(36).slice(2)}`);

    const nowMs = this.now();
    const base = options.initialSnapshot ?? {
      ...createSeedSnapshot(nowMs),
      currentMemberId: seedIds.ada,
    };
    const draft = cloneDraft(base);
    this.ensureInboxes(draft);
    this.reconcileNotifications(draft);
    this.state = { ...base, threads: draft.threads, links: draft.links };
  }

  getState = (): BrawnSnapshot => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  createChannel(input: CreateChannelInput): ThreadId {
    const draft = cloneDraft(this.state);
    const name = input.name.trim().toLowerCase();
    const body = validateBody(CONTENT_TYPES.channel, {
      schemaVersion: SCHEMA_VERSION,
      name,
      ...(input.topic?.trim() ? { topic: input.topic.trim() } : {}),
      ...(input.purpose?.trim() ? { purpose: input.purpose.trim() } : {}),
    });
    this.assertUniqueChannelName(draft, body.name);
    const directory = this.directoryOf(draft, 'channels');
    const createdAt = this.stamp(draft);
    const channelId = this.newThreadId(draft, 'channel');
    draft.threads[channelId] = {
      id: channelId,
      contentType: CONTENT_TYPES.channel,
      parentId: directory,
      body,
      createdAt,
    };
    this.addLink(draft, 'contentAuthor', channelId, this.state.currentMemberId, createdAt);
    this.addLink(draft, 'channelMember', this.state.currentMemberId, channelId, createdAt, {
      role: 'moderator',
      notify: 'all',
      joinedAt: createdAt,
    });
    this.commitDraft(draft);
    return channelId;
  }

  updateChannel(
    channelId: ThreadId,
    patch: Partial<Pick<ChannelBody, 'name' | 'topic' | 'purpose'>>,
  ): void {
    const channel = this.requireChannel(channelId);
    this.requireModerator(channelId);
    const draft = cloneDraft(this.state);
    const nextName = patch.name !== undefined ? patch.name.trim().toLowerCase() : channel.body.name;
    const nextBody = validateBody(CONTENT_TYPES.channel, {
      ...channel.body,
      ...(patch.name !== undefined ? { name: nextName } : {}),
      ...(patch.topic !== undefined ? { topic: patch.topic.trim() } : {}),
      ...(patch.purpose !== undefined ? { purpose: patch.purpose.trim() } : {}),
    });
    if (nextBody.name !== channel.body.name) this.assertUniqueChannelName(draft, nextBody.name, channelId);
    draft.threads[channelId] = {
      ...channel,
      body: nextBody,
      updatedAt: this.stamp(draft),
    };
    this.commitDraft(draft);
  }

  joinChannel(channelId: ThreadId): void {
    const channel = this.requireUsableChannel(channelId);
    const draft = cloneDraft(this.state);
    if (this.membership(draft, this.state.currentMemberId, channelId)) return;
    const joinedAt = this.stamp(draft);
    this.addLink(draft, 'channelMember', this.state.currentMemberId, channelId, joinedAt, {
      role: 'member',
      notify: 'mentions',
      joinedAt,
    });
    this.commitDraft(draft);
    void channel;
  }

  leaveChannel(channelId: ThreadId): void {
    const channel = this.requireUsableChannel(channelId);
    const mine = this.membership(this.state, this.state.currentMemberId, channelId);
    if (!mine) return;
    const draft = cloneDraft(this.state);
    const otherModerators = draft.links.filter(
      (link) =>
        link.relation === 'channelMember' &&
        link.to === channelId &&
        link.from !== this.state.currentMemberId &&
        link.fields?.role === 'moderator',
    );
    if (mine.fields?.role === 'moderator' && otherModerators.length === 0) {
      const otherMembers = draft.links.some(
        (link) =>
          link.relation === 'channelMember' &&
          link.to === channelId &&
          link.from !== this.state.currentMemberId,
      );
      if (otherMembers) {
        throw new Error(
          `Promote another moderator of #${channel.body.name} before leaving.`,
        );
      }
    }
    draft.links = draft.links.filter(
      (link) =>
        !(
          link.from === this.state.currentMemberId &&
          link.to === channelId &&
          (link.relation === 'channelMember' || link.relation === 'readMarker')
        ),
    );
    this.reconcileNotifications(draft);
    this.commitDraft(draft);
  }

  setWorkspaceRole(memberId: ThreadId, role: WorkspaceRole): void {
    if (!isWorkspaceRole(role)) throw new Error('Unknown workspace role.');
    if (!this.state.threads[memberId] || this.state.threads[memberId]!.contentType !== CONTENT_TYPES.member) {
      throw new Error('That member no longer exists.');
    }
    const explicit = this.state.links.filter((link) => link.relation === 'workspaceMember');
    const roleOf = (id: ThreadId): WorkspaceRole => {
      const found = explicit.find((link) => link.from === id)?.fields?.role;
      if (found && isWorkspaceRole(found)) return found;
      if (id === this.state.currentMemberId) return 'owner';
      if (explicit.length === 0) return 'member';
      return 'guest';
    };
    const actorRole = roleOf(this.state.currentMemberId);
    const targetRole = roleOf(memberId);
    if (!roleCan(actorRole, 'manage_roles') && !(actorRole === 'admin' && (role === 'member' || role === 'guest'))) {
      throw new Error('Only a workspace owner can change roles.');
    }
    if (actorRole === 'admin' && (targetRole === 'owner' || targetRole === 'admin' || role === 'owner' || role === 'admin')) {
      throw new Error('Only a workspace owner can promote or change an admin or owner.');
    }
    if (targetRole === 'owner' && role !== 'owner') {
      const owners = Object.values(this.state.threads)
        .filter((thread) => thread.contentType === CONTENT_TYPES.member)
        .filter((thread) => roleOf(thread.id) === 'owner');
      if (owners.length <= 1) throw new Error('A workspace must keep at least one owner.');
    }
    if (actorRole === 'admin' && targetRole === 'owner') {
      throw new Error('Only a workspace owner can change another owner.');
    }
    const draft = cloneDraft(this.state);
    const existing = draft.links.find((link) => link.relation === 'workspaceMember' && link.from === memberId);
    const createdAt = this.stamp(draft);
    if (existing) {
      existing.fields = { ...existing.fields, role };
    } else {
      this.addLink(draft, 'workspaceMember', memberId, this.state.orgId, createdAt, { role });
    }
    this.commitDraft(draft);
  }

  setChannelNotification(channelId: ThreadId, notify: NotifyLevel): void {
    this.requireUsableChannel(channelId);
    const mine = this.membership(this.state, this.state.currentMemberId, channelId);
    if (!mine) throw new Error('Join the channel before changing its notification setting.');
    validateChannelMemberFields(mine.fields?.role ?? 'member', notify);
    const draft = cloneDraft(this.state);
    draft.links = draft.links.map((link) =>
      link.id === mine.id ? { ...link, fields: { ...link.fields, notify } } : link,
    );
    this.commitDraft(draft);
  }

  sendMessage(input: SendMessageInput): ThreadId {
    const channel = this.requireUsableChannel(input.channelId);
    this.requireMember(channel.id);
    const draft = cloneDraft(this.state);
    const body = activeMessage(input.text, Boolean(input.broadcast));
    let parentId = channel.id;

    if (input.parentId) {
      const parent = draft.threads[input.parentId];
      if (!parent || parent.contentType !== CONTENT_TYPES.message) {
        throw new Error('The thread you are replying to no longer exists.');
      }
      if (parent.body.state !== 'active') {
        throw new Error('Replies are closed on a deleted message.');
      }
      if (this.channelIdOf(draft, parent.id) !== channel.id) {
        throw new Error('A reply must stay in the same channel as its parent message.');
      }
      // Replies to replies are allowed: every response is a child thread.
      parentId = parent.id;
    }

    const createdAt = this.stamp(draft);
    const messageId = this.newThreadId(draft, 'message');
    draft.threads[messageId] = {
      id: messageId,
      contentType: CONTENT_TYPES.message,
      parentId,
      body,
      createdAt,
    };
    this.addLink(draft, 'contentAuthor', messageId, this.state.currentMemberId, createdAt);
    this.syncMentionLinks(draft, messageId, body.text, createdAt);
    this.reconcileNotifications(draft);
    this.commitDraft(draft);
    return messageId;
  }

  editMessage(messageId: ThreadId, text: string): void {
    const message = this.requireMessage(messageId);
    if (message.body.state !== 'active') throw new Error('Deleted messages cannot be edited.');
    if (this.authorIdOf(this.state, messageId) !== this.state.currentMemberId) {
      throw new Error('You can only edit your own messages.');
    }
    const draft = cloneDraft(this.state);
    const body = activeMessage(text, message.body.broadcast === true);
    const updatedAt = this.stamp(draft);
    draft.threads[messageId] = { ...message, body, updatedAt };
    this.syncMentionLinks(draft, messageId, body.text, updatedAt);
    this.reconcileNotifications(draft);
    this.commitDraft(draft);
  }

  deleteMessage(messageId: ThreadId): void {
    const message = this.requireMessage(messageId);
    if (message.body.state === 'deleted') return;
    if (this.authorIdOf(this.state, messageId) !== this.state.currentMemberId) {
      throw new Error('You can only delete your own messages.');
    }
    const draft = cloneDraft(this.state);
    const updatedAt = this.stamp(draft);
    // Tombstone the node instead of removing it so nested replies keep a parent.
    draft.threads[messageId] = { ...message, body: deletedMessage(), updatedAt };
    draft.links = draft.links.filter(
      (link) =>
        !(
          (link.relation === 'like' || link.relation === 'mention') &&
          (link.to === messageId || link.from === messageId)
        ),
    );
    this.reconcileNotifications(draft);
    this.commitDraft(draft);
  }

  toggleLike(messageId: ThreadId): boolean {
    const message = this.requireMessage(messageId);
    if (message.body.state !== 'active') throw new Error('Deleted messages cannot be liked.');
    const channelId = this.channelIdOf(this.state, messageId);
    if (!channelId) throw new Error('Message has no channel.');
    this.requireMember(channelId);
    const draft = cloneDraft(this.state);
    const existing = draft.links.find(
      (link) =>
        link.relation === 'like' &&
        link.from === this.state.currentMemberId &&
        link.to === messageId,
    );
    if (existing) {
      draft.links = draft.links.filter((link) => link.id !== existing.id);
      this.commitDraft(draft);
      return false;
    }
    this.addLink(draft, 'like', this.state.currentMemberId, messageId, this.stamp(draft));
    this.commitDraft(draft);
    return true;
  }

  markChannelRead(channelId: ThreadId): void {
    this.requireUsableChannel(channelId);
    if (!this.membership(this.state, this.state.currentMemberId, channelId)) return;
    const draft = cloneDraft(this.state);
    const timeline = Object.values(draft.threads)
      .filter(
        (thread) =>
          thread.contentType === CONTENT_TYPES.message && thread.parentId === channelId,
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    const last = timeline[timeline.length - 1];
    let fields: Record<string, string>;
    if (last) {
      fields = { lastReadAt: last.createdAt, lastReadThread: last.id };
    } else {
      fields = { lastReadAt: this.stamp(draft) };
      validateReadMarker(fields.lastReadAt!);
    }
    const existing = draft.links.find(
      (link) =>
        link.relation === 'readMarker' &&
        link.from === this.state.currentMemberId &&
        link.to === channelId,
    );
    if (existing) {
      draft.links = draft.links.map((link) =>
        link.id === existing.id ? { ...link, fields } : link,
      );
    } else {
      this.addLink(draft, 'readMarker', this.state.currentMemberId, channelId, this.stamp(draft), fields);
    }
    this.commitDraft(draft);
  }

  markNotificationRead(notificationId: ThreadId, read = true): void {
    const notification = this.state.threads[notificationId];
    if (!notification || notification.contentType !== CONTENT_TYPES.notification) {
      throw new Error('Notification not found.');
    }
    const inbox = notification.parentId ? this.state.threads[notification.parentId] : undefined;
    const owner = this.state.links.find(
      (link) => link.relation === 'inboxOwner' && link.to === inbox?.id,
    );
    if (!inbox || owner?.from !== this.state.currentMemberId) {
      throw new Error('You can only change your own notifications.');
    }
    const draft = cloneDraft(this.state);
    const existing = draft.links.find(
      (link) =>
        link.relation === 'notificationRead' &&
        link.from === this.state.currentMemberId &&
        link.to === notificationId,
    );
    if (read && !existing) {
      this.addLink(draft, 'notificationRead', this.state.currentMemberId, notificationId, this.stamp(draft));
    } else if (!read && existing) {
      draft.links = draft.links.filter((link) => link.id !== existing.id);
    } else {
      return;
    }
    this.commitDraft(draft);
  }

  updateCurrentMember(patch: UpdateCurrentMemberInput): void {
    const memberId = this.state.currentMemberId;
    const thread = this.requireMemberThread(memberId);
    const draft = cloneDraft(this.state);
    const merged = {
      ...thread.body,
      ...(patch.handle !== undefined ? { handle: patch.handle.trim().toLowerCase() } : {}),
      ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
      ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      ...(patch.bio !== undefined ? { bio: patch.bio.trim() } : {}),
      ...(patch.pronouns !== undefined ? { pronouns: patch.pronouns.trim() } : {}),
      ...(patch.accent !== undefined ? { accent: patch.accent } : {}),
    } as MemberBody;
    if (patch.status === null) {
      delete merged.status;
    } else if (patch.status !== undefined) {
      merged.status = patch.status;
    }
    const body = validateBody(CONTENT_TYPES.member, merged);
    if (body.handle !== thread.body.handle) {
      const taken = Object.values(draft.threads).some(
        (candidate) =>
          candidate.contentType === CONTENT_TYPES.member &&
          candidate.id !== memberId &&
          candidate.body.handle === body.handle,
      );
      if (taken) throw new Error(`@${body.handle} is already taken.`);
    }
    draft.threads[memberId] = { ...thread, body, updatedAt: this.stamp(draft) };
    this.commitDraft(draft);
  }

  /** Apply a snapshot received from another tab/device without re-broadcasting it. */
  applyExternalSnapshot(snapshot: BrawnSnapshot): void {
    if (snapshot.version !== 1 || !snapshot.threads || !snapshot.links) {
      throw new Error('Unsupported Brawn snapshot.');
    }
    this.state = { ...snapshot };
    this.emit();
    this.options.persist?.(this.state);
  }

  resetDemo(): void {
    const draft = cloneDraft({
      ...createSeedSnapshot(this.now()),
      currentMemberId: seedIds.ada,
    });
    this.ensureInboxes(draft);
    this.reconcileNotifications(draft);
    this.state = {
      ...this.state,
      version: 1,
      orgId: seedIds.org,
      currentMemberId: seedIds.ada,
      threads: draft.threads,
      links: draft.links,
      revision: this.state.revision + 1,
    };
    this.emit();
    this.options.persist?.(this.state);
    this.options.broadcast?.(this.state);
  }

  // --- internals ------------------------------------------------------------

  private commitDraft(draft: Draft): void {
    this.state = {
      ...this.state,
      threads: draft.threads,
      links: draft.links,
      revision: this.state.revision + 1,
    };
    this.emit();
    this.options.persist?.(this.state);
    this.options.broadcast?.(this.state);
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private requireChannel(channelId: ThreadId): ThreadRecord & { contentType: typeof CONTENT_TYPES.channel } {
    const thread = this.state.threads[channelId];
    if (!thread || thread.contentType !== CONTENT_TYPES.channel) {
      throw new Error('Channel not found.');
    }
    return thread;
  }

  private requireUsableChannel(channelId: ThreadId): ThreadRecord & { contentType: typeof CONTENT_TYPES.channel } {
    const channel = this.requireChannel(channelId);
    if (channel.body.archived) throw new Error(`#${channel.body.name} is archived.`);
    return channel;
  }

  private requireMessage(messageId: ThreadId): ThreadRecord & { contentType: typeof CONTENT_TYPES.message } {
    const thread = this.state.threads[messageId];
    if (!thread || thread.contentType !== CONTENT_TYPES.message) {
      throw new Error('Message not found.');
    }
    return thread;
  }

  private requireMemberThread(memberId: ThreadId): ThreadRecord & { contentType: typeof CONTENT_TYPES.member } {
    const thread = this.state.threads[memberId];
    if (!thread || thread.contentType !== CONTENT_TYPES.member) {
      throw new Error('Member not found.');
    }
    return thread;
  }

  private requireMember(channelId: ThreadId): void {
    if (!this.membership(this.state, this.state.currentMemberId, channelId)) {
      throw new Error('Join the channel to take part in the conversation.');
    }
  }

  private requireModerator(channelId: ThreadId): void {
    const link = this.membership(this.state, this.state.currentMemberId, channelId);
    if (!link || link.fields?.role !== 'moderator') {
      throw new Error('Only a channel moderator can change channel settings.');
    }
  }

  private membership(data: Pick<WorkspaceSnapshot, 'links'>, memberId: ThreadId, channelId: ThreadId): LinkRecord | undefined {
    return data.links.find(
      (link) =>
        link.relation === 'channelMember' && link.from === memberId && link.to === channelId,
    );
  }

  private authorIdOf(data: Pick<WorkspaceSnapshot, 'links'>, threadId: ThreadId): ThreadId | undefined {
    return data.links.find((link) => link.relation === 'contentAuthor' && link.from === threadId)?.to;
  }

  private channelIdOf(data: Draft, threadId: ThreadId): ThreadId | undefined {
    let cursor: ThreadRecord | undefined = data.threads[threadId];
    const seen = new Set<string>();
    while (cursor) {
      if (cursor.contentType === CONTENT_TYPES.channel) return cursor.id;
      if (!cursor.parentId || seen.has(cursor.parentId)) return undefined;
      seen.add(cursor.parentId);
      cursor = data.threads[cursor.parentId];
    }
    return undefined;
  }

  private directoryOf(draft: Draft, kind: 'channels' | 'members' | 'notifications'): ThreadId {
    for (const thread of Object.values(draft.threads)) {
      if (thread.contentType === CONTENT_TYPES.directory && thread.body.kind === kind) return thread.id;
    }
    throw new Error(`Missing ${kind} directory.`);
  }

  private assertUniqueChannelName(draft: Draft, name: string, exceptId?: ThreadId): void {
    const exists = Object.values(draft.threads).some(
      (thread) =>
        thread.contentType === CONTENT_TYPES.channel &&
        thread.id !== exceptId &&
        thread.body.name === name,
    );
    if (exists) throw new Error(`#${name} already exists in this workspace.`);
  }

  private newThreadId(draft: Draft, prefix: string): ThreadId {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const id = asThreadId(this.idFactory(prefix));
      if (!draft.threads[id]) return id;
    }
    throw new Error('Could not allocate a unique thread id.');
  }

  private newLinkId(draft: Draft, relation: LinkRelation): string {
    const taken = new Set(draft.links.map((link) => link.id));
    const base = this.idFactory(`link_${relation}`);
    let id = base;
    let n = 1;
    while (taken.has(id)) {
      n += 1;
      id = `${base}_${n}`;
    }
    return id;
  }

  private stamp(draft: Draft): string {
    let latest = this.now();
    const consider = (value: string | undefined): void => {
      if (!value) return;
      const ms = Date.parse(value);
      if (Number.isFinite(ms) && ms > latest) latest = ms;
    };
    for (const thread of Object.values(draft.threads)) {
      consider(thread.createdAt);
      consider(thread.updatedAt);
    }
    for (const link of draft.links) consider(link.createdAt);
    return new Date(latest + 1).toISOString();
  }

  private addLink(
    draft: Draft,
    relation: LinkRelation,
    from: ThreadId,
    to: ThreadId,
    createdAt: string,
    fields?: Record<string, string>,
  ): LinkRecord {
    const existing = draft.links.find(
      (link) => link.relation === relation && link.from === from && link.to === to,
    );
    if (existing) return existing;
    const link: LinkRecord = {
      id: this.newLinkId(draft, relation),
      relation,
      from,
      to,
      createdAt,
      ...(fields ? { fields: { ...fields } } : {}),
    };
    draft.links.push(link);
    return link;
  }

  private syncMentionLinks(draft: Draft, messageId: ThreadId, text: string, createdAt: string): void {
    draft.links = draft.links.filter(
      (link) => !(link.relation === 'mention' && link.from === messageId),
    );
    const handles = new Set(extractMentions(text));
    if (handles.size === 0) return;
    for (const thread of Object.values(draft.threads)) {
      if (thread.contentType !== CONTENT_TYPES.member) continue;
      if (!handles.has(thread.body.handle)) continue;
      this.addLink(draft, 'mention', messageId, thread.id, createdAt);
    }
  }

  private ensureInboxes(draft: Draft): void {
    const notificationsDir = this.directoryOf(draft, 'notifications');
    for (const thread of Object.values(draft.threads)) {
      if (thread.contentType !== CONTENT_TYPES.member) continue;
      const existing = draft.links.find(
        (link) =>
          link.relation === 'inboxOwner' &&
          link.from === thread.id &&
          draft.threads[link.to]?.contentType === CONTENT_TYPES.inbox,
      );
      if (existing) continue;
      const createdAt = this.stamp(draft);
      const inboxId = this.newThreadId(draft, 'inbox');
      draft.threads[inboxId] = {
        id: inboxId,
        contentType: CONTENT_TYPES.inbox,
        parentId: notificationsDir,
        body: { schemaVersion: SCHEMA_VERSION },
        createdAt,
      };
      this.addLink(draft, 'inboxOwner', thread.id, inboxId, createdAt);
    }
  }

  /**
   * Rebuild the notification inbox projection. Existing notification threads
   * are reused by (recipient, subject, kind); obsolete or duplicate ones are
   * removed. Running this twice produces the same notifications.
   */
  private reconcileNotifications(draft: Draft): void {
    const desired = deriveDesiredNotifications({ threads: draft.threads, links: draft.links });
    const ownerByInbox = new Map<string, ThreadId>();
    for (const link of draft.links) {
      if (link.relation === 'inboxOwner') ownerByInbox.set(link.to, link.from);
    }
    const subjectByNotification = new Map<string, ThreadId>();
    for (const link of draft.links) {
      if (link.relation === 'notificationSubject') subjectByNotification.set(link.from, link.to);
    }
    const existingByKey = new Map<string, ThreadId[]>();
    for (const thread of Object.values(draft.threads)) {
      if (thread.contentType !== CONTENT_TYPES.notification) continue;
      const inboxId = thread.parentId;
      const owner = inboxId ? ownerByInbox.get(inboxId) : undefined;
      const subjectId = subjectByNotification.get(thread.id);
      if (!owner || !subjectId) continue;
      const key = notificationKey(owner, subjectId, thread.body.kind);
      const list = existingByKey.get(key) ?? [];
      list.push(thread.id);
      existingByKey.set(key, list);
    }

    const keep = new Set<ThreadId>();
    for (const item of desired) {
      const candidates = existingByKey.get(item.key)?.filter((id) => !keep.has(id)) ?? [];
      const reusable = candidates[0];
      if (reusable) {
        keep.add(reusable);
        continue;
      }
      const id = this.newThreadId(draft, 'notification');
      const body: NotificationBody = validateBody(CONTENT_TYPES.notification, {
        schemaVersion: SCHEMA_VERSION,
        kind: item.kind,
      });
      // The notification thread takes the time of the event that caused it, not
      // the time the inbox happened to be materialized. Rebuilding an inbox
      // therefore preserves ordering and relative timestamps.
      const createdAt = item.eventAt || this.stamp(draft);
      draft.threads[id] = {
        id,
        contentType: CONTENT_TYPES.notification,
        parentId: item.inboxId,
        body,
        createdAt,
      };
      this.addLink(draft, 'notificationSubject', id, item.subjectId, createdAt);
      keep.add(id);
    }

    for (const thread of Object.values(draft.threads)) {
      if (thread.contentType !== CONTENT_TYPES.notification) continue;
      if (keep.has(thread.id)) continue;
      this.removeThread(draft, thread.id);
    }
  }

  private removeThread(draft: Draft, threadId: ThreadId): void {
    delete draft.threads[threadId];
    draft.links = draft.links.filter((link) => link.from !== threadId && link.to !== threadId);
  }
}

function cloneDraft(snapshot: BrawnSnapshot): Draft {
  return { threads: { ...snapshot.threads }, links: [...snapshot.links] };
}

/** Re-encode a body to guarantee it is contract-valid before a transport write. */
export function serializedBody<T extends ThreadRecord['contentType']>(
  contentType: T,
  body: Extract<ThreadRecord, { contentType: T }>['body'],
): string {
  return encodeBody(contentType, body as never);
}

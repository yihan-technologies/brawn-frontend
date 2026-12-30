import {
  CONTENT_TYPES,
  type ChannelRole,
  type NotificationKind,
  type NotifyLevel,
  type WorkspaceRole,
} from './constants';
import { isWorkspaceRole } from './permissions';
import {
  asThreadId,
  type BrawnSnapshot,
  type LinkRecord,
  type ThreadId,
  type ThreadRecord,
} from './models';
import type { MemberBody } from './contract';

export const MEMBER_ACCENTS = ['teal', 'orange', 'violet', 'blue', 'rose', 'lime', 'amber', 'slate'] as const;
export type MemberAccent = (typeof MEMBER_ACCENTS)[number];

export interface MemberView {
  id: ThreadId;
  handle: string;
  displayName: string;
  accountId: string;
  title: string;
  bio: string;
  pronouns: string;
  accent: MemberAccent;
  status?: { text: string; emoji?: string };
  initials: string;
  isCurrent: boolean;
}

export interface ChannelView {
  id: ThreadId;
  name: string;
  topic: string;
  purpose: string;
  archived: boolean;
  memberIds: ThreadId[];
  memberCount: number;
  joined: boolean;
  role?: ChannelRole;
  notify?: NotifyLevel;
  unreadCount: number;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  lastMessageAuthor?: string;
  latestActivityAt?: string;
}

export interface MessageView {
  id: ThreadId;
  channelId: ThreadId;
  parentId?: ThreadId;
  author: MemberView;
  text: string;
  state: 'active' | 'deleted';
  deleted: boolean;
  broadcast: boolean;
  createdAt: string;
  updatedAt?: string;
  edited: boolean;
  likeCount: number;
  likedByMe: boolean;
  mentionedMemberIds: ThreadId[];
  replies: MessageView[];
  replyCount: number;
  directReplyCount: number;
  depth: number;
}

export interface NotificationView {
  id: ThreadId;
  kind: NotificationKind;
  recipientId: ThreadId;
  subjectId: ThreadId;
  subjectIsChannel: boolean;
  actor?: MemberView;
  channelId?: ThreadId;
  channelName?: string;
  preview: string;
  createdAt: string;
  read: boolean;
  /** Root message id to pass to the thread pane, when the subject is a message. */
  threadRootId?: ThreadId;
}

export interface ThreadSummary {
  root: MessageView;
  channel: ChannelView;
  lastActivityAt: string;
  participatedByMe: boolean;
  mentionedMe: boolean;
}

export function getOrg(data: BrawnSnapshot): { id: ThreadId; name: string; slug: string; description: string } {
  const org = data.threads[data.orgId];
  if (!org || org.contentType !== CONTENT_TYPES.org) {
    return { id: data.orgId, name: 'Brawn', slug: 'brawn', description: '' };
  }
  return {
    id: org.id,
    name: org.body.name,
    slug: org.body.slug,
    description: org.body.description ?? '',
  };
}

function accentFor(accent: string | undefined, handle: string): MemberAccent {
  if (accent && (MEMBER_ACCENTS as readonly string[]).includes(accent)) return accent as MemberAccent;
  let hash = 0;
  for (const char of handle) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return MEMBER_ACCENTS[hash % MEMBER_ACCENTS.length]!;
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = [...parts[0]!][0] ?? '';
  const last = parts.length > 1 ? ([...parts[parts.length - 1]!][0] ?? '') : '';
  return (first + last).toUpperCase();
}

function toMemberView(thread: ThreadRecord, body: MemberBody, currentMemberId: ThreadId): MemberView {
  return {
    id: thread.id,
    handle: body.handle,
    displayName: body.displayName,
    accountId: body.accountId,
    title: body.title ?? '',
    bio: body.bio ?? '',
    pronouns: body.pronouns ?? '',
    accent: accentFor(body.accent, body.handle),
    status: body.status,
    initials: initialsFor(body.displayName),
    isCurrent: thread.id === currentMemberId,
  };
}

export function getMembers(data: BrawnSnapshot): MemberView[] {
  const out: MemberView[] = [];
  for (const thread of Object.values(data.threads)) {
    if (thread.contentType !== CONTENT_TYPES.member) continue;
    out.push(toMemberView(thread, thread.body, data.currentMemberId));
  }
  return out.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

/**
 * Resolve a member's workspace role. Explicit `workspaceMember` links win.
 * A snapshot created before those links existed keeps its historical
 * behaviour: the current member is the owner and everyone else is a member.
 */
export function getWorkspaceRole(data: BrawnSnapshot, memberId: ThreadId): WorkspaceRole {
  const explicit = data.links.find(
    (link) => link.relation === 'workspaceMember' && link.from === memberId,
  );
  if (explicit?.fields?.role && isWorkspaceRole(explicit.fields.role)) {
    return explicit.fields.role;
  }
  const anyExplicit = data.links.some((link) => link.relation === 'workspaceMember');
  if (!anyExplicit) return memberId === data.currentMemberId ? 'owner' : 'member';
  // Migration compatibility: a snapshot may gain links for newly changed
  // members before the current owner's own link has been backfilled.
  if (memberId === data.currentMemberId) return 'owner';
  return 'guest';
}

export function getCurrentMember(data: BrawnSnapshot): MemberView | undefined {
  return getMembers(data).find((member) => member.isCurrent);
}

export function getMember(data: BrawnSnapshot, memberId: ThreadId | undefined): MemberView | undefined {
  if (!memberId) return undefined;
  const thread = data.threads[memberId];
  if (!thread || thread.contentType !== CONTENT_TYPES.member) return undefined;
  return toMemberView(thread, thread.body, data.currentMemberId);
}

export function getMemberByHandle(data: BrawnSnapshot, handle: string): MemberView | undefined {
  return getMembers(data).find((member) => member.handle === handle.toLowerCase());
}

function sortedByCreated<T extends { createdAt: string; id: string }>(items: T[]): T[] {
  return items.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function linksOf(data: BrawnSnapshot, relation: LinkRecord['relation']): LinkRecord[] {
  return data.links.filter((link) => link.relation === relation);
}

function childrenOf(data: BrawnSnapshot, parentId: ThreadId, contentType?: string): ThreadRecord[] {
  const out: ThreadRecord[] = [];
  for (const thread of Object.values(data.threads)) {
    if (thread.parentId !== parentId) continue;
    if (contentType && thread.contentType !== contentType) continue;
    out.push(thread);
  }
  return sortedByCreated(out.map((thread) => ({ ...thread, createdAt: thread.createdAt })));
}

function authorIdOf(data: BrawnSnapshot, contentId: ThreadId): ThreadId | undefined {
  return data.links.find((link) => link.relation === 'contentAuthor' && link.from === contentId)?.to;
}

function likeLinksOf(data: BrawnSnapshot, messageId: ThreadId): LinkRecord[] {
  return data.links.filter((link) => link.relation === 'like' && link.to === messageId);
}

function mentionIdsOf(data: BrawnSnapshot, messageId: ThreadId): ThreadId[] {
  return data.links
    .filter((link) => link.relation === 'mention' && link.from === messageId)
    .map((link) => link.to);
}

function buildMessageView(
  data: BrawnSnapshot,
  thread: ThreadRecord & { contentType: typeof CONTENT_TYPES.message },
  channelId: ThreadId,
  depth: number,
): MessageView {
  const author = getMember(data, authorIdOf(data, thread.id)) ?? missingMember(thread.id);
  const childMessages = childrenOf(data, thread.id, CONTENT_TYPES.message).filter(
    (child): child is ThreadRecord & { contentType: typeof CONTENT_TYPES.message } =>
      child.contentType === CONTENT_TYPES.message,
  );
  const replies = childMessages.map((child) => buildMessageView(data, child, channelId, depth + 1));
  const likes = likeLinksOf(data, thread.id);
  return {
    id: thread.id,
    channelId,
    ...(thread.parentId && thread.parentId !== channelId ? { parentId: thread.parentId } : {}),
    author,
    text: thread.body.text,
    state: thread.body.state,
    deleted: thread.body.state === 'deleted',
    broadcast: thread.body.broadcast === true,
    createdAt: thread.createdAt,
    ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
    edited: Boolean(thread.updatedAt && thread.updatedAt !== thread.createdAt),
    likeCount: likes.length,
    likedByMe: likes.some((link) => link.from === data.currentMemberId),
    mentionedMemberIds: mentionIdsOf(data, thread.id),
    replies,
    replyCount: replies.reduce((sum, reply) => sum + 1 + reply.replyCount, 0),
    directReplyCount: replies.length,
    depth,
  };
}

function missingMember(seed: string): MemberView {
  const handle = 'unknown';
  return {
    id: asThreadId(`missing:${seed}`),
    handle,
    displayName: 'Former member',
    accountId: '',
    title: '',
    bio: '',
    pronouns: '',
    accent: 'slate',
    initials: '?',
    isCurrent: false,
  };
}

function topLevelMessageThreads(
  data: BrawnSnapshot,
  channelId: ThreadId,
): Array<ThreadRecord & { contentType: typeof CONTENT_TYPES.message }> {
  return childrenOf(data, channelId, CONTENT_TYPES.message).filter(
    (thread): thread is ThreadRecord & { contentType: typeof CONTENT_TYPES.message } =>
      thread.contentType === CONTENT_TYPES.message,
  );
}

export function getChannelMessages(data: BrawnSnapshot, channelId: ThreadId): MessageView[] {
  return topLevelMessageThreads(data, channelId).map((thread) =>
    buildMessageView(data, thread, channelId, 0),
  );
}

/** Return the root message of the thread containing messageId. */
export function getThreadRootId(data: BrawnSnapshot, messageId: ThreadId): ThreadId | undefined {
  let cursor: ThreadRecord | undefined = data.threads[messageId];
  const seen = new Set<string>();
  while (cursor) {
    if (cursor.contentType !== CONTENT_TYPES.message) return undefined;
    const parent = cursor.parentId ? data.threads[cursor.parentId] : undefined;
    if (!parent || parent.contentType !== CONTENT_TYPES.message) return cursor.id;
    if (seen.has(parent.id)) return undefined;
    seen.add(parent.id);
    cursor = parent;
  }
  return undefined;
}

export function getThread(data: BrawnSnapshot, rootMessageId: ThreadId): MessageView | undefined {
  const root = data.threads[rootMessageId];
  if (!root || root.contentType !== CONTENT_TYPES.message) return undefined;
  const channelId = channelIdOfThread(root, data);
  if (!channelId) return undefined;
  return buildMessageView(data, root, channelId, 0);
}

function channelIdOfThread(thread: ThreadRecord, data: BrawnSnapshot): ThreadId | undefined {
  let cursor: ThreadRecord | undefined = thread;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor.contentType === CONTENT_TYPES.channel) return cursor.id;
    if (!cursor.parentId || seen.has(cursor.parentId)) return undefined;
    seen.add(cursor.parentId);
    cursor = data.threads[cursor.parentId];
  }
  return undefined;
}

function channelView(data: BrawnSnapshot, thread: ThreadRecord & { contentType: typeof CONTENT_TYPES.channel }): ChannelView {
  const id = thread.id;
  const memberLinks = linksOf(data, 'channelMember').filter((link) => link.to === id);
  const myLink = memberLinks.find((link) => link.from === data.currentMemberId);
  const timeline = getChannelMessages(data, id);
  const last = timeline[timeline.length - 1];
  const marker = linksOf(data, 'readMarker').find(
    (link) => link.to === id && link.from === data.currentMemberId,
  );
  let unreadCount = 0;
  if (myLink) {
    const startIndex = markerStartIndex(timeline, marker);
    for (let i = startIndex; i < timeline.length; i += 1) {
      const message = timeline[i]!;
      if (message.author.id !== data.currentMemberId && !message.deleted) unreadCount += 1;
    }
  }
  const latestReplyTime = timeline.reduce((latest, message) => {
    const threadLatest = latestInTree(message);
    return threadLatest > latest ? threadLatest : latest;
  }, '');
  const lastMessageAt = last?.createdAt;
  return {
    id,
    name: thread.body.name,
    topic: thread.body.topic ?? '',
    purpose: thread.body.purpose ?? '',
    archived: thread.body.archived === true,
    memberIds: memberLinks.map((link) => link.from),
    memberCount: memberLinks.length,
    joined: Boolean(myLink),
    ...(myLink?.fields?.role ? { role: myLink.fields.role as ChannelRole } : {}),
    ...(myLink?.fields?.notify ? { notify: myLink.fields.notify as NotifyLevel } : {}),
    unreadCount,
    ...(lastMessageAt ? { lastMessageAt } : {}),
    ...(last ? { lastMessagePreview: last.deleted ? 'Message deleted' : preview(last.text), lastMessageAuthor: last.author.displayName } : {}),
    ...(latestReplyTime ? { latestActivityAt: latestReplyTime } : lastMessageAt ? { latestActivityAt: lastMessageAt } : {}),
  };
}

function markerStartIndex(timeline: MessageView[], marker: LinkRecord | undefined): number {
  if (!marker) return 0;
  const markerThread = marker.fields?.lastReadThread;
  if (markerThread) {
    const index = timeline.findIndex((message) => message.id === markerThread);
    if (index >= 0) return index + 1;
  }
  const at = marker.fields?.lastReadAt;
  if (!at) return 0;
  const index = timeline.findIndex((message) => message.createdAt > at);
  return index >= 0 ? index : timeline.length;
}

function latestInTree(message: MessageView): string {
  let latest = message.createdAt;
  for (const reply of message.replies) {
    const replyLatest = latestInTree(reply);
    if (replyLatest > latest) latest = replyLatest;
  }
  return latest;
}

function preview(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}…` : flat;
}

export function getChannels(data: BrawnSnapshot): ChannelView[] {
  const channels: ChannelView[] = [];
  for (const thread of Object.values(data.threads)) {
    if (thread.contentType !== CONTENT_TYPES.channel) continue;
    channels.push(channelView(data, thread));
  }
  return channels.sort((a, b) => a.name.localeCompare(b.name));
}

export function getChannel(data: BrawnSnapshot, channelId: ThreadId | undefined): ChannelView | undefined {
  if (!channelId) return undefined;
  return getChannels(data).find((channel) => channel.id === channelId);
}

export function getNotifications(data: BrawnSnapshot, memberId = data.currentMemberId): NotificationView[] {
  const inboxLink = linksOf(data, 'inboxOwner').find((link) => link.from === memberId);
  if (!inboxLink) return [];
  const inboxId = inboxLink.to;
  const readIds = new Set(
    linksOf(data, 'notificationRead')
      .filter((link) => link.from === memberId)
      .map((link) => link.to),
  );
  const out: NotificationView[] = [];
  for (const thread of Object.values(data.threads)) {
    if (thread.contentType !== CONTENT_TYPES.notification || thread.parentId !== inboxId) continue;
    if (thread.body.hidden === true) continue;
    const subjectLink = linksOf(data, 'notificationSubject').find((link) => link.from === thread.id);
    const subjectId = subjectLink?.to ?? (thread.body.subjectId ? asThreadId(thread.body.subjectId) : undefined);
    if (!subjectId) continue;
    const subject = data.threads[subjectId];
    if (!subject) continue;
    const subjectIsChannel = subject.contentType === CONTENT_TYPES.channel;
    const actorId = subjectIsChannel ? undefined : authorIdOf(data, subject.id);
    const actor = getMember(data, actorId);
    const channelId = channelIdOfThread(subject, data);
    const channel = channelId ? data.threads[channelId] : undefined;
    let previewText = '';
    let threadRootId: ThreadId | undefined;
    if (subject.contentType === CONTENT_TYPES.message) {
      previewText = subject.body.state === 'deleted' ? 'Message deleted' : preview(subject.body.text);
      threadRootId = getThreadRootId(data, subject.id) ?? subject.id;
    } else if (subject.contentType === CONTENT_TYPES.channel) {
      previewText = subject.body.topic ?? '';
    }
    out.push({
      id: thread.id,
      kind: thread.body.kind,
      recipientId: memberId,
      subjectId: subject.id,
      subjectIsChannel,
      ...(actor ? { actor } : {}),
      ...(channelId ? { channelId } : {}),
      ...(channel?.contentType === CONTENT_TYPES.channel ? { channelName: channel.body.name } : {}),
      preview: previewText,
      createdAt: thread.createdAt,
      read: readIds.has(thread.id),
      ...(threadRootId ? { threadRootId } : {}),
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function getUnreadNotificationCount(data: BrawnSnapshot): number {
  return getNotifications(data).filter((notification) => !notification.read).length;
}

export function getTotalUnreadChannelCount(data: BrawnSnapshot): number {
  return getChannels(data).reduce((sum, channel) => sum + channel.unreadCount, 0);
}

export function getThreadSummaries(data: BrawnSnapshot): ThreadSummary[] {
  const out: ThreadSummary[] = [];
  for (const channel of getChannels(data)) {
    for (const root of getChannelMessages(data, channel.id)) {
      if (root.replyCount === 0 && root.mentionedMemberIds.length === 0) continue;
      const { participated, mentioned } = threadParticipation(data, root);
      if (!participated && !mentioned) continue;
      out.push({
        root,
        channel,
        lastActivityAt: latestInTree(root),
        participatedByMe: participated,
        mentionedMe: mentioned,
      });
    }
  }
  return out.sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}

function threadParticipation(data: BrawnSnapshot, root: MessageView): { participated: boolean; mentioned: boolean } {
  let participated = root.author.id === data.currentMemberId;
  let mentioned = root.mentionedMemberIds.includes(data.currentMemberId);
  const visit = (message: MessageView): void => {
    if (message.author.id === data.currentMemberId) participated = true;
    if (message.mentionedMemberIds.includes(data.currentMemberId)) mentioned = true;
    message.replies.forEach(visit);
  };
  visit(root);
  return { participated, mentioned };
}

export function findChannelNameForThread(data: BrawnSnapshot, root: MessageView): string | undefined {
  return getChannel(data, root.channelId)?.name;
}

export function collectThreadMessages(root: MessageView): MessageView[] {
  const out: MessageView[] = [root];
  for (const reply of root.replies) out.push(...collectThreadMessages(reply));
  return out;
}

import { CONTENT_TYPES, type LinkRelation, type NotificationKind } from './constants';
import type { LinkRecord, ThreadId, ThreadRecord, WorkspaceSnapshot } from './models';

/** One notification that should exist for the current domain state. */
export interface DesiredNotification {
  key: string;
  recipientId: ThreadId;
  inboxId: ThreadId;
  subjectId: ThreadId;
  kind: 'mention' | 'reply';
  /** When the mention/reply happened. Used as the materialized thread's time. */
  eventAt: string;
}

export type NotificationProjectionInput = Pick<WorkspaceSnapshot, 'threads' | 'links'>;

export function notificationKey(
  recipientId: ThreadId,
  subjectId: ThreadId,
  kind: NotificationKind,
): string {
  return `${recipientId}|${subjectId}|${kind}`;
}

/**
 * Derive the complete desired notification set from domain state.
 *
 * Notifications are a rebuildable projection: the input contains no prior
 * notification threads or read state. Re-running this against the same source
 * data produces the same keys, so materialization can be idempotent and an
 * inbox can be deleted and rebuilt without losing source messages.
 */
export function deriveDesiredNotifications(input: NotificationProjectionInput): DesiredNotification[] {
  const { threads, links } = input;

  const membersByRelation = indexLinks(links);
  const inboxByMember = new Map<ThreadId, ThreadId>();
  for (const link of membersByRelation.inboxOwner) inboxByMember.set(link.from, link.to);
  const authorByMessage = new Map<ThreadId, ThreadId>();
  for (const link of membersByRelation.contentAuthor) authorByMessage.set(link.from, link.to);

  const membershipAt = (channelId: ThreadId, memberId: ThreadId): string | undefined => {
    const link = membersByRelation.channelMember.find(
      (link) => link.to === channelId && link.from === memberId,
    );
    return link ? (link.fields?.joinedAt ?? link.createdAt) : undefined;
  };
  // A notification is only created for content added while the recipient was
  // already a channel member. Joining an old public channel must not replay
  // every historical mention.
  const wasMemberAt = (channelId: ThreadId, memberId: ThreadId, at: string): boolean => {
    const joinedAt = membershipAt(channelId, memberId);
    return joinedAt !== undefined && joinedAt <= at;
  };

  const desired = new Map<string, DesiredNotification>();
  const add = (
    recipientId: ThreadId,
    subjectId: ThreadId,
    kind: DesiredNotification['kind'],
    eventAt: string,
  ): void => {
    const inboxId = inboxByMember.get(recipientId);
    if (!inboxId) return;
    const subject = threads[subjectId];
    if (!subject) return;
    const channelId = channelOf(subject, threads);
    if (!channelId || !wasMemberAt(channelId, recipientId, eventAt)) return;
    const key = notificationKey(recipientId, subjectId, kind);
    if (desired.has(key)) return;
    desired.set(key, { key, recipientId, inboxId, subjectId, kind, eventAt });
  };

  for (const thread of Object.values(threads)) {
    if (thread.contentType !== CONTENT_TYPES.message) continue;
    if (thread.body.state !== 'active') continue;

    const authorId = authorByMessage.get(thread.id);
    const channelId = channelOf(thread, threads);
    if (!channelId || !authorId || membershipAt(channelId, authorId) === undefined) continue;

    const mentioned = new Set<ThreadId>();
    for (const link of membersByRelation.mention) {
      if (link.from !== thread.id) continue;
      mentioned.add(link.to);
      if (link.to !== authorId) add(link.to, thread.id, 'mention', link.createdAt);
    }

    if (!thread.parentId) continue;
    const parent = threads[thread.parentId];
    if (parent?.contentType !== CONTENT_TYPES.message) continue;
    const parentAuthor = authorByMessage.get(parent.id);
    if (parentAuthor && parentAuthor !== authorId && !mentioned.has(parentAuthor)) {
      add(parentAuthor, thread.id, 'reply', thread.createdAt);
    }
  }

  return [...desired.values()].sort((a, b) => a.key.localeCompare(b.key));
}

function indexLinks(links: LinkRecord[]): Record<LinkRelation, LinkRecord[]> {
  const out: Record<LinkRelation, LinkRecord[]> = {
    channelMember: [],
    contentAuthor: [],
    like: [],
    mention: [],
    notificationSubject: [],
    notificationRead: [],
    readMarker: [],
    inboxOwner: [],
    workspaceMember: [],
    memberAccount: [],
  };
  for (const link of links) {
    out[link.relation]?.push(link);
  }
  return out;
}

function channelOf(thread: ThreadRecord, threads: Record<string, ThreadRecord>): ThreadId | undefined {
  let cursor: ThreadRecord | undefined = thread;
  const seen = new Set<string>();
  while (cursor) {
    if (cursor.contentType === CONTENT_TYPES.channel) return cursor.id;
    if (!cursor.parentId || seen.has(cursor.parentId)) return undefined;
    seen.add(cursor.parentId);
    cursor = threads[cursor.parentId];
  }
  return undefined;
}

/** Exposed for selectors/tests that need the same channel resolution. */
export function channelIdOf(
  threadId: string,
  threads: Record<string, ThreadRecord>,
): ThreadId | undefined {
  const thread = threads[threadId];
  return thread ? channelOf(thread, threads) : undefined;
}

export function inboxIdFromSnapshot(
  snapshot: Pick<WorkspaceSnapshot, 'links'>,
  memberId: ThreadId,
): ThreadId | undefined {
  return snapshot.links.find((link) => link.relation === 'inboxOwner' && link.from === memberId)?.to;
}

import { describe, expect, it } from 'vitest';
import {
  CONTENT_TYPES,
  DemoBrawnStore,
  asThreadId,
  createSeedSnapshot,
  deriveDesiredNotifications,
  getChannel,
  getChannelMessages,
  getChannels,
  getCurrentMember,
  getNotifications,
  getThread,
  getThreadSummaries,
  getUnreadNotificationCount,
  getWorkspaceRole,
  seedIds,
  type BrawnSnapshot,
  type WorkspaceSnapshot,
} from '../src';

const NOW = Date.parse('2026-12-22T12:00:00.000Z');

function makeStore() {
  let n = 0;
  let now = NOW;
  return new DemoBrawnStore({
    now: () => now,
    idFactory: (prefix) => `${prefix}_${++n}`,
  });
}

describe('workspace roles', () => {
  it('stores Slack-style roles as signed workspaceMember links and protects the last owner', () => {
    const store = makeStore();
    // Legacy snapshots with no ACL links resolve to owner/current + member.
    expect(getWorkspaceRole(store.getState(), seedIds.ada)).toBe('owner');
    expect(getWorkspaceRole(store.getState(), seedIds.maya)).toBe('member');

    store.setWorkspaceRole(seedIds.maya, 'admin');
    expect(getWorkspaceRole(store.getState(), seedIds.maya)).toBe('admin');
    expect(
      store.getState().links.some(
        (link) => link.relation === 'workspaceMember' && link.from === seedIds.maya && link.fields?.role === 'admin',
      ),
    ).toBe(true);

    // Roles are updates to the member -> workspace link, not a parallel table.
    store.setWorkspaceRole(seedIds.maya, 'guest');
    expect(getWorkspaceRole(store.getState(), seedIds.maya)).toBe('guest');

    // The current owner is the last owner and cannot demote themselves.
    expect(() => store.setWorkspaceRole(seedIds.ada, 'member')).toThrow(/at least one owner/i);
  });
});

describe('seed workspace', () => {
  it('projects seed notifications without storing them in the seed itself', () => {
    const raw = createSeedSnapshot(NOW);
    expect(Object.values(raw.threads).some((t) => t.contentType === CONTENT_TYPES.notification)).toBe(false);
    const store = new DemoBrawnStore({ initialSnapshot: { ...raw, currentMemberId: seedIds.ada }, now: () => NOW });
    const state = store.getState();
    const notifications = getNotifications(state);
    expect(notifications).toHaveLength(3);
    expect(new Set(notifications.map((n) => n.kind))).toEqual(new Set(['mention', 'reply']));
    expect(getUnreadNotificationCount(state)).toBe(3);
  });

  it('derives channel unread counts from membership and read markers', () => {
    const store = makeStore();
    const state = store.getState();
    const byName = Object.fromEntries(getChannels(state).map((c) => [c.name, c]));
    expect(byName['design-critique']!.unreadCount).toBe(2);
    expect(byName.engineering!.unreadCount).toBe(1);
    expect(byName.general!.unreadCount).toBe(0);
    expect(byName.random!.joined).toBe(false);
    expect(byName.random!.unreadCount).toBe(0);
  });

  it('builds recursive reply trees and thread summaries', () => {
    const state = makeStore().getState();
    const root = getThread(state, asThreadId('t_m_d1'))!;
    const firstReply = root.replies.find((r) => r.id === 't_m_d1_a')!;
    expect(firstReply.replies[0]!.replies[0]!.id).toBe('t_m_d1_a_1_a');
    expect(root.replyCount).toBe(4);
    expect(root.likeCount).toBe(3);

    const summaries = getThreadSummaries(state);
    expect(summaries.some((s) => s.root.id === 't_m_d2')).toBe(true);
    expect(summaries.some((s) => s.root.id === 't_m_d4')).toBe(true);
  });
});

describe('notification projection', () => {
  it('is idempotent when re-applied to its own output', () => {
    const store = makeStore();
    const first = store.getState();
    const firstIds = getNotifications(first).map((n) => n.id);
    const reopened = new DemoBrawnStore({ initialSnapshot: first, now: () => NOW, idFactory: (p) => `${p}_unused` });
    expect(getNotifications(reopened.getState()).map((n) => n.id)).toEqual(firstIds);
  });

  it('rebuilds a deleted inbox projection from source data', () => {
    const store = makeStore();
    const original = store.getState();
    const stripped: WorkspaceSnapshot = {
      version: 1,
      orgId: original.orgId,
      revision: original.revision,
      threads: Object.fromEntries(
        Object.entries(original.threads).filter(([, t]) => t.contentType !== CONTENT_TYPES.notification),
      ),
      links: original.links.filter(
        (l) => l.relation !== 'notificationSubject' && l.relation !== 'notificationRead',
      ),
    };
    const rebuilt = new DemoBrawnStore({
      initialSnapshot: { ...stripped, currentMemberId: original.currentMemberId },
      now: () => NOW,
      idFactory: (prefix) => `${prefix}_rebuilt_${Math.random().toString(36).slice(2, 8)}`,
    });
    expect(getNotifications(rebuilt.getState())).toHaveLength(3);
    expect(getUnreadNotificationCount(rebuilt.getState())).toBe(3);
  });

  it('does not replay old mentions when a member rejoins a channel', () => {
    const store = makeStore();
    store.leaveChannel(seedIds.design);
    expect(getUnreadNotificationCount(store.getState())).toBe(0);
    store.joinChannel(seedIds.design);
    expect(getUnreadNotificationCount(store.getState())).toBe(0);
  });

  it('creates a mention notification only for content after membership', () => {
    const store = makeStore();
    const state = store.getState();
    const before = deriveDesiredNotifications(state);
    const late = {
      ...state,
      links: state.links.map((l) =>
        l.relation === 'channelMember' && l.from === seedIds.ada && l.to === seedIds.design
          ? (() => {
              const lateAt = new Date(NOW + 60_000).toISOString();
              return { ...l, createdAt: lateAt, fields: { ...l.fields, joinedAt: lateAt } };
            })()
          : l,
      ),
    };
    const after = deriveDesiredNotifications(late);
    const adaDesignBefore = before.filter((n) => n.recipientId === seedIds.ada);
    const adaDesignAfter = after.filter((n) => n.recipientId === seedIds.ada);
    expect(adaDesignBefore.length).toBe(3);
    expect(adaDesignAfter.length).toBe(0);
  });
});

describe('commands', () => {
  it('sends messages, nested replies, mentions and preserves children on delete', () => {
    const store = makeStore();
    const rootId = store.sendMessage({ channelId: seedIds.design, text: 'A new idea for the sidebar @maya' });
    const replyUnderRoot = store.sendMessage({
      channelId: seedIds.design,
      parentId: rootId,
      text: 'A first response',
    });
    const nestedId = store.sendMessage({
      channelId: seedIds.design,
      parentId: replyUnderRoot,
      text: 'A response to the response',
    });
    // Replying to Maya's seeded message creates a reply notification for Maya.
    const replyToMaya = store.sendMessage({
      channelId: seedIds.design,
      parentId: asThreadId('t_m_d1'),
      text: 'Replying to the original sidebar idea.',
    });
    let state = store.getState();
    expect(getThread(state, rootId)?.replies[0]?.replies[0]?.id).toBe(nestedId);
    const mayaNotice = getNotifications(state, seedIds.maya).some(
      (n) => n.kind === 'mention' && n.subjectId === rootId,
    );
    expect(mayaNotice).toBe(true);
    const replyNotice = getNotifications(state, seedIds.maya).some(
      (n) => n.kind === 'reply' && n.subjectId === replyToMaya,
    );
    expect(replyNotice).toBe(true);

    store.toggleLike(rootId);
    expect(getThread(store.getState(), rootId)?.likedByMe).toBe(true);
    store.toggleLike(rootId);
    expect(getThread(store.getState(), rootId)?.likedByMe).toBe(false);

    store.toggleLike(nestedId);
    store.editMessage(rootId, 'An edited idea without a mention');
    state = store.getState();
    expect(getThread(state, rootId)?.edited).toBe(true);
    expect(getNotifications(state, seedIds.maya).some((n) => n.subjectId === rootId)).toBe(false);
    expect(state.links.some((l) => l.relation === 'mention' && l.from === rootId)).toBe(false);

    store.deleteMessage(rootId);
    state = store.getState();
    const root = getThread(state, rootId)!;
    expect(root.deleted).toBe(true);
    expect(root.text).toBe('');
    expect(root.replies[0]?.replies[0]?.id).toBe(nestedId);
    expect(state.links.some((l) => l.relation === 'like' && l.to === nestedId)).toBe(true);
    expect(() => store.sendMessage({ channelId: seedIds.design, parentId: rootId, text: 'too late' })).toThrow();
  });

  it('marks a channel read and notification read state', () => {
    const store = makeStore();
    store.markChannelRead(seedIds.design);
    expect(getChannel(store.getState(), seedIds.design)?.unreadCount).toBe(0);
    const notice = getNotifications(store.getState())[0]!;
    store.markNotificationRead(notice.id);
    expect(getNotifications(store.getState()).find((n) => n.id === notice.id)?.read).toBe(true);
    expect(getUnreadNotificationCount(store.getState())).toBe(2);
    store.markNotificationRead(notice.id, false);
    expect(getUnreadNotificationCount(store.getState())).toBe(3);
  });

  it('creates channels with the creator as moderator and unique names', () => {
    const store = makeStore();
    const id = store.createChannel({ name: 'Research', topic: 'Customer notes' });
    const state = store.getState();
    const channel = getChannel(state, id)!;
    expect(channel.name).toBe('research');
    expect(channel.joined).toBe(true);
    expect(channel.role).toBe('moderator');
    expect(() => store.createChannel({ name: 'research' })).toThrow(/already exists/);
    expect(getChannelMessages(state, id)).toEqual([]);
    store.setChannelNotification(id, 'all');
    expect(getChannel(store.getState(), id)?.notify).toBe('all');
  });

  it('updates the current member and enforces unique handles', () => {
    const store = makeStore();
    store.updateCurrentMember({ displayName: 'Ada Byron', bio: 'Still counting.', status: null });
    expect(getCurrentMember(store.getState())?.displayName).toBe('Ada Byron');
    expect(getCurrentMember(store.getState())?.status).toBeUndefined();
    expect(() => store.updateCurrentMember({ handle: 'maya' })).toThrow(/already taken/);
  });

  it('publishes snapshots and accepts external snapshots without rebroadcasting', () => {
    const broadcasts: BrawnSnapshot[] = [];
    let persisted = 0;
    const store = new DemoBrawnStore({
      now: () => NOW,
      idFactory: (p) => `${p}_${Math.random().toString(36).slice(2, 8)}`,
      broadcast: (s) => broadcasts.push(s),
      persist: () => {
        persisted += 1;
      },
    });
    store.sendMessage({ channelId: seedIds.design, text: 'Broadcast me' });
    expect(broadcasts).toHaveLength(1);
    expect(persisted).toBe(1);
    const external = { ...broadcasts[0]! };
    store.applyExternalSnapshot(external);
    expect(persisted).toBe(2);
    expect(broadcasts).toHaveLength(1);
  });
});

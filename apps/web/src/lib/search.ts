import {
  CONTENT_TYPES,
  collectThreadMessages,
  getChannel,
  getChannelMessages,
  getChannels,
  getMembers,
  getThreadRootId,
  getThread,
  type BrawnSnapshot,
  type ThreadId,
} from '@brawn/core';

export type SearchResultKind = 'channel' | 'member' | 'message';

export interface SearchResult {
  id: string;
  kind: SearchResultKind;
  title: string;
  subtitle: string;
  score: number;
  channelId?: ThreadId;
  threadRootId?: ThreadId;
  messageId?: ThreadId;
  memberId?: ThreadId;
  notJoined?: boolean;
}

function scoreText(text: string, query: string): number {
  const haystack = text.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase().trim();
  if (!needle) return 0.1;
  if (haystack === needle) return 100;
  if (haystack.startsWith(needle)) return 70;
  const wordStart = new RegExp(`(^|[\\s#@_-])${escapeRegExp(needle)}`).test(haystack);
  if (wordStart) return 55;
  if (haystack.includes(needle)) return 30;
  return 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function searchWorkspace(data: BrawnSnapshot, rawQuery: string): SearchResult[] {
  const query = rawQuery.trim();
  const results: SearchResult[] = [];
  const channels = getChannels(data);
  const members = getMembers(data);

  for (const channel of channels) {
    const score = query
      ? Math.max(
          scoreText(channel.name, query.replace(/^#/, '')),
          scoreText(channel.topic, query) * 0.5,
          scoreText(channel.purpose, query) * 0.4,
        )
      : channel.joined
        ? 8
        : 0;
    if (score <= 0) continue;
    results.push({
      id: `channel:${channel.id}`,
      kind: 'channel',
      title: `#${channel.name}`,
      subtitle: channel.topic || channel.purpose || `${channel.memberCount} members`,
      score,
      channelId: channel.id,
      notJoined: !channel.joined,
    });
  }

  for (const member of members) {
    const score = query
      ? Math.max(
          scoreText(member.displayName, query),
          scoreText(member.handle, query.replace(/^@/, '')) * 0.95,
          scoreText(member.title, query) * 0.5,
        )
      : member.isCurrent
        ? -1
        : 5;
    if (score <= 0) continue;
    results.push({
      id: `member:${member.id}`,
      kind: 'member',
      title: member.displayName,
      subtitle: `${member.title ? `${member.title} · ` : ''}@${member.handle}`,
      score,
      memberId: member.id,
    });
  }

  for (const channel of channels) {
    const roots = getChannelMessages(data, channel.id);
    for (const root of roots) {
      const messages = collectThreadMessages(root);
      for (const message of messages) {
        if (message.deleted) continue;
        const score = query
          ? Math.max(scoreText(message.text, query), scoreText(message.author.displayName, query) * 0.4)
          : 0;
        if (score <= 0) continue;
        const threadRootId = getThreadRootId(data, message.id) ?? root.id;
        results.push({
          id: `message:${message.id}`,
          kind: 'message',
          title: message.author.displayName,
          subtitle: message.text.replace(/\s+/g, ' ').trim(),
          score,
          channelId: channel.id,
          threadRootId,
          messageId: message.id,
        });
        // Only include a message once even when found through nested replies.
        if (threadRootId !== root.id && getThread(data, threadRootId)) {
          // still push; dedupe is by message id below
        }
      }
    }
  }

  const seen = new Set<string>();
  return results
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .filter((result) => {
      if (seen.has(result.id)) return false;
      seen.add(result.id);
      return true;
    })
    .slice(0, 24);
}

export function searchResultChannelName(data: BrawnSnapshot, channelId: ThreadId | undefined): string {
  return getChannel(data, channelId)?.name ?? 'channel';
}

export function isChannelOrMemberContent(contentType: string): boolean {
  return contentType === CONTENT_TYPES.channel || contentType === CONTENT_TYPES.member;
}

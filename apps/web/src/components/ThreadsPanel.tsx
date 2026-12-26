import {
  collectThreadMessages,
  getThreadSummaries,
  type BrawnSnapshot,
  type MemberView,
  type ThreadId,
  type ThreadSummary,
} from '@brawn/core';
import { Hash, MessageSquareText, Search, Sparkles } from 'lucide-react';
import { AvatarStack } from './Avatar';
import { plainTextPreview } from './Markdown';
import { relativeTime } from '../lib/time';

export function ThreadSummaryList({
  summaries,
  onOpenThread,
  limit,
}: {
  summaries: ThreadSummary[];
  onOpenThread: (summary: ThreadSummary) => void;
  limit?: number;
}) {
  const shown = limit ? summaries.slice(0, limit) : summaries;
  return (
    <div className="thread-summary-list">
      {shown.map((summary) => {
        const replies = collectThreadMessages(summary.root).slice(1);
        const participants = replies
          .map((reply) => reply.author)
          .filter(
            (author, index, all) => all.findIndex((candidate) => candidate.id === author.id) === index,
          );
        return (
          <button
            type="button"
            key={summary.root.id}
            className="thread-summary"
            onClick={() => onOpenThread(summary)}
          >
            <span className="thread-summary__icon" aria-hidden="true">
              <MessageSquareText size={17} />
            </span>
            <span className="thread-summary__body">
              <span className="thread-summary__meta">
                <strong>{summary.root.author.displayName}</strong>
                <span className="thread-summary__channel">
                  <Hash size={11} aria-hidden="true" /> {summary.channel.name}
                </span>
                {summary.mentionedMe ? <span className="pill pill--accent">Mentioned you</span> : null}
              </span>
              <span className="thread-summary__text">
                {summary.root.deleted
                  ? 'This message was deleted'
                  : plainTextPreview(summary.root.text, 170)}
              </span>
              <span className="thread-summary__footer">
                {participants.length > 0 ? <AvatarStack members={participants} max={3} size="xs" /> : null}
                <span>
                  {summary.root.replyCount === 0
                    ? 'No replies yet — be the first'
                    : `${summary.root.replyCount} ${summary.root.replyCount === 1 ? 'reply' : 'replies'}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>Active {relativeTime(summary.lastActivityAt)}</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function ThreadsPanel({
  data,
  onOpenThread,
  onOpenSearch,
}: {
  data: BrawnSnapshot;
  currentMember: MemberView;
  onOpenThread: (summary: ThreadSummary) => void;
  onOpenSearch: () => void;
}) {
  const summaries = getThreadSummaries(data);
  const mentioned = summaries.filter((summary) => summary.mentionedMe).length;

  return (
    <section className="panel-page" aria-label="Threads">
      <header className="panel-header">
        <div>
          <p className="eyebrow">Your conversations</p>
          <h1 className="panel-title">Threads</h1>
          <p className="panel-subtitle">
            Every reply is its own thread, so conversations can keep their shape as they grow.
          </p>
        </div>
        <div className="panel-header__actions">
          <button type="button" className="icon-button" onClick={onOpenSearch} aria-label="Search workspace">
            <Search size={18} />
          </button>
        </div>
      </header>

      <div className="panel-toolbar">
        <div className="summary-chips">
          <span className="summary-chip">
            <Sparkles size={14} aria-hidden="true" /> {summaries.length} active{' '}
            {summaries.length === 1 ? 'thread' : 'threads'}
          </span>
          {mentioned > 0 ? (
            <span className="summary-chip summary-chip--accent">{mentioned} mentioned you</span>
          ) : null}
        </div>
      </div>

      {summaries.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__icon">
            <MessageSquareText size={26} aria-hidden="true" />
          </div>
          <h2>No threads yet</h2>
          <p>Open a message in a channel and reply in thread. Threads you start or join will collect here.</p>
        </div>
      ) : (
        <div className="panel-body">
          <ThreadSummaryList summaries={summaries} onOpenThread={onOpenThread} />
        </div>
      )}
    </section>
  );
}

export function threadLocation(summary: ThreadSummary): { channelId: ThreadId; rootId: ThreadId } {
  return { channelId: summary.channel.id, rootId: summary.root.id };
}

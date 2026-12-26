import { useEffect, useMemo, useRef, useState } from 'react';
import {
  collectThreadMessages,
  getChannel,
  getThread,
  type MemberView,
  type MessageView,
  type ThreadId,
} from '@brawn/core';
import { Hash, MessageSquareText, Reply, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { Composer } from './Composer';
import { MessageItem } from './MessageItem';
import { useBrawnSnapshot, useBrawnStore } from '../lib/store';

function findMessage(root: MessageView, id: ThreadId | null): MessageView | undefined {
  if (!id) return undefined;
  return collectThreadMessages(root).find((message) => message.id === id);
}

export function ThreadPane({
  channelId,
  rootId,
  focusId,
  currentMember,
  members,
  onClose,
  onOpenProfile,
}: {
  channelId: ThreadId;
  rootId: ThreadId;
  focusId?: ThreadId;
  currentMember: MemberView;
  members: MemberView[];
  onClose: () => void;
  onOpenProfile: (member: MemberView) => void;
}) {
  const data = useBrawnSnapshot();
  const store = useBrawnStore();
  const root = useMemo(() => getThread(data, rootId), [data, rootId]);
  const channel = getChannel(data, channelId);
  const [replyTargetId, setReplyTargetId] = useState<ThreadId | null>(rootId);
  const paneEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!root) {
      setReplyTargetId(null);
      return;
    }
    const requested = focusId && focusId !== rootId ? findMessage(root, focusId) : undefined;
    setReplyTargetId(requested && !requested.deleted ? requested.id : rootId);
    // Only reset when the thread/focus changes, not on every new reply.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootId, focusId]);

  useEffect(() => {
    if (!focusId) return;
    const element = document.getElementById(`message-${focusId}`);
    element?.scrollIntoView?.({ block: 'center' });
  }, [focusId, rootId]);

  if (!root) {
    return (
      <aside className="thread-pane" aria-label="Thread">
        <div className="thread-header">
          <div>
            <h2 className="thread-title">Thread</h2>
            <p className="thread-subtitle">This conversation is no longer available.</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close thread">
            <X size={18} />
          </button>
        </div>
        <div className="empty-state empty-state--compact">
          <MessageSquareText size={28} aria-hidden="true" />
          <h3>Nothing to show here</h3>
          <p>The message may have been removed from your workspace.</p>
        </div>
      </aside>
    );
  }

  const requestedTarget = findMessage(root, replyTargetId);
  const effectiveTarget =
    requestedTarget && !requestedTarget.deleted ? requestedTarget : !root.deleted ? root : undefined;
  const replyingToRoot = effectiveTarget?.id === root.id;
  const allReplies = collectThreadMessages(root).slice(1);

  function renderMessage(message: MessageView, nested: boolean) {
    return (
      <div
        key={message.id}
        className={`thread-node ${nested ? 'thread-node--nested' : 'thread-node--root'}`}
      >
        <MessageItem
          message={message}
          currentMember={currentMember}
          members={members}
          variant="thread"
          focused={focusId === message.id}
          onReply={(target) => setReplyTargetId(target.id)}
          onOpenProfile={onOpenProfile}
        />
        {message.replies.length > 0 ? (
          <div className="thread-children">
            {message.replies.map((reply) => renderMessage(reply, true))}
          </div>
        ) : null}
      </div>
    );
  }

  async function sendReply(text: string): Promise<void> {
    if (!effectiveTarget) return;
    await store.sendMessage({ channelId: root!.channelId, parentId: effectiveTarget.id, text });
    window.setTimeout(() => {
      paneEndRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
    }, 40);
  }

  return (
    <aside className="thread-pane" aria-label="Thread">
      <header className="thread-header">
        <div className="thread-header__title">
          <span className="thread-header__icon" aria-hidden="true">
            <MessageSquareText size={16} />
          </span>
          <div>
            <h2 className="thread-title">Thread</h2>
            <p className="thread-subtitle">
              {channel ? (
                <>
                  <Hash size={12} aria-hidden="true" /> {channel.name}
                </>
              ) : (
                'Channel conversation'
              )}
              <span aria-hidden="true"> · </span>
              {allReplies.length} {allReplies.length === 1 ? 'reply' : 'replies'}
            </p>
          </div>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close thread">
          <X size={18} />
        </button>
      </header>

      <div className="thread-scroll">
        {renderMessage(root, false)}
        <div ref={paneEndRef} />
      </div>

      <div className="thread-composer-area">
        {effectiveTarget && !replyingToRoot ? (
          <div className="replying-to">
            <Reply size={13} aria-hidden="true" />
            <Avatar member={effectiveTarget.author} size="xs" />
            <span>
              Replying to <strong>{effectiveTarget.author.displayName}</strong>
            </span>
            {!root.deleted ? (
              <button
                type="button"
                className="ghost-button ghost-button--tiny"
                onClick={() => setReplyTargetId(root.id)}
              >
                Reply to thread
              </button>
            ) : null}
          </div>
        ) : null}
        <Composer
          key={`${root.id}:${effectiveTarget?.id ?? 'closed'}`}
          compact
          placeholder={
            effectiveTarget
              ? replyingToRoot
                ? 'Reply in thread…'
                : `Reply to ${effectiveTarget.author.displayName}…`
              : 'Replies are closed'
          }
          members={members}
          disabled={!effectiveTarget}
          disabledReason={
            root.deleted
              ? 'This message was deleted. Choose an active reply to continue the conversation.'
              : 'Replies are closed on this message.'
          }
          onSend={sendReply}
        />
      </div>
    </aside>
  );
}

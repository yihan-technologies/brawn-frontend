import { useState } from 'react';
import {
  collectThreadMessages,
  type MemberView,
  type MessageView,
} from '@brawn/core';
import {
  Check,
  Flame,
  MessageSquareReply,
  Pencil,
  Trash2,
  X,
} from 'lucide-react';
import { Avatar, AvatarStack } from './Avatar';
import { Markdown } from './Markdown';
import { useBrawnStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { formatFullDate, formatClock, relativeTime } from '../lib/time';

interface MessageItemProps {
  message: MessageView;
  currentMember: MemberView;
  members: MemberView[];
  variant?: 'timeline' | 'thread';
  focused?: boolean;
  onOpenThread?: (message: MessageView) => void;
  onReply?: (message: MessageView) => void;
  onOpenProfile?: (member: MemberView) => void;
}

export function MessageItem({
  message,
  currentMember,
  members,
  variant = 'timeline',
  focused = false,
  onOpenThread,
  onReply,
  onOpenProfile,
}: MessageItemProps) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.text);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const mine = message.author.id === currentMember.id;
  const canEdit = mine && !message.deleted;
  const canReply = !message.deleted;

  async function toggleLike(): Promise<void> {
    try {
      await store.toggleLike(message.id);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the like.', 'error');
    }
  }

  function beginEdit(): void {
    setDraft(message.text);
    setEditing(true);
    setConfirmDelete(false);
  }

  async function saveEdit(): Promise<void> {
    try {
      await store.editMessage(message.id, draft);
      setEditing(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save the edit.', 'error');
    }
  }

  async function remove(): Promise<void> {
    try {
      await store.deleteMessage(message.id);
      setConfirmDelete(false);
      setEditing(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the message.', 'error');
    }
  }

  function openThread(): void {
    onOpenThread?.(message);
  }

  const threadMessages = variant === 'timeline' ? collectThreadMessages(message) : [];
  const participants = threadMessages
    .slice(1)
    .map((reply) => reply.author)
    .filter((author, index, all) => all.findIndex((candidate) => candidate.id === author.id) === index);
  const lastReplyAt = threadMessages
    .slice(1)
    .reduce((latest, reply) => (reply.createdAt > latest ? reply.createdAt : latest), '');

  return (
    <article
      className={`message-row ${variant === 'thread' ? 'message-row--thread' : ''} ${
        message.deleted ? 'is-deleted' : ''
      } ${focused ? 'is-focused' : ''}`}
      id={`message-${message.id}`}
      data-message-id={message.id}
      aria-label={`Message from ${message.author.displayName}`}
    >
      <button
        type="button"
        className="message-avatar-button"
        onClick={() => onOpenProfile?.(message.author)}
        aria-label={`Open ${message.author.displayName}'s profile`}
      >
        <Avatar member={message.author} size={variant === 'thread' ? 'sm' : 'md'} showStatus={variant === 'timeline'} />
      </button>

      <div className="message-body">
        <header className="message-meta">
          <button
            type="button"
            className="message-author"
            onClick={() => onOpenProfile?.(message.author)}
          >
            {message.author.displayName}
          </button>
          {message.author.title ? <span className="message-role">{message.author.title}</span> : null}
          <time
            className="message-time"
            dateTime={message.createdAt}
            title={formatFullDate(message.createdAt)}
          >
            {formatClock(message.createdAt)}
          </time>
          {message.edited && !message.deleted ? (
            <span className="message-edited" title="This message was edited">
              edited
            </span>
          ) : null}
        </header>

        {editing ? (
          <div className="message-editor">
            <textarea
              className="textarea message-editor__input"
              value={draft}
              aria-label="Edit message"
              autoFocus
              rows={3}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setEditing(false);
                }
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  saveEdit();
                }
              }}
            />
            <div className="message-editor__actions">
              <span className="message-editor__hint">Markdown supported · ⌘↵ to save</span>
              <button
                type="button"
                className="secondary-button secondary-button--small"
                onClick={() => setEditing(false)}
              >
                <X size={14} /> Cancel
              </button>
              <button
                type="button"
                className="primary-button primary-button--small"
                onClick={saveEdit}
                disabled={!draft.trim() || draft.trim() === message.text.trim()}
              >
                <Check size={14} /> Save
              </button>
            </div>
          </div>
        ) : message.deleted ? (
          <p className="message-deleted">
            <Trash2 size={14} aria-hidden="true" />
            <span>This message was deleted</span>
          </p>
        ) : (
          <Markdown text={message.text} className="message-text" />
        )}

        {!editing && !message.deleted ? (
          <div className="message-reactions">
            {message.likeCount > 0 || message.likedByMe ? (
              <button
                type="button"
                className={`reaction-chip ${message.likedByMe ? 'is-active' : ''}`}
                aria-pressed={message.likedByMe}
                aria-label={`${message.likeCount} ${message.likeCount === 1 ? 'like' : 'likes'}. ${
                  message.likedByMe ? 'Remove your like' : 'Like this message'
                }`}
                onClick={toggleLike}
              >
                <Flame size={13} aria-hidden="true" />
                <span>{message.likeCount}</span>
              </button>
            ) : null}
          </div>
        ) : null}

        {variant === 'timeline' && message.replyCount > 0 && !editing ? (
          <button type="button" className="reply-summary" onClick={openThread}>
            <AvatarStack members={participants} max={3} size="xs" />
            <span className="reply-summary__text">
              <strong>
                {message.replyCount} {message.replyCount === 1 ? 'reply' : 'replies'}
              </strong>
              <span>
                {lastReplyAt ? `Last reply ${relativeTime(lastReplyAt)}` : 'Open thread'}
              </span>
            </span>
          </button>
        ) : null}

        {!editing && !message.deleted ? (
          <div className="message-actions" role="group" aria-label="Message actions">
            <button
              type="button"
              className={`action-button ${message.likedByMe ? 'is-active' : ''}`}
              aria-pressed={message.likedByMe}
              aria-label={message.likedByMe ? 'Unlike message' : 'Like message'}
              title={message.likedByMe ? 'Unlike' : 'Like'}
              onClick={toggleLike}
            >
              <Flame size={15} />
            </button>
            {variant === 'thread' ? (
              <button
                type="button"
                className="action-button"
                aria-label="Reply to this message"
                title="Reply in thread"
                disabled={!canReply}
                onClick={() => onReply?.(message)}
              >
                <MessageSquareReply size={15} />
              </button>
            ) : (
              <button
                type="button"
                className="action-button"
                aria-label="Reply in thread"
                title="Reply in thread"
                onClick={openThread}
              >
                <MessageSquareReply size={15} />
              </button>
            )}
            {canEdit ? (
              <>
                <button
                  type="button"
                  className="action-button"
                  aria-label="Edit message"
                  title="Edit message"
                  onClick={beginEdit}
                >
                  <Pencil size={14} />
                </button>
                <button
                  type="button"
                  className="action-button action-button--danger"
                  aria-label="Delete message"
                  title="Delete message"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={14} />
                </button>
              </>
            ) : null}
          </div>
        ) : null}

        {confirmDelete ? (
          <div className="delete-confirm" role="alertdialog" aria-label="Confirm delete message">
            <span>Delete this message? Any replies will stay in the thread.</span>
            <button type="button" className="ghost-button ghost-button--small" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button type="button" className="danger-button danger-button--small" onClick={remove}>
              Delete
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

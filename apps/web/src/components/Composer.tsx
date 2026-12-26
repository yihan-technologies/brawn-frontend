import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import type { MemberView } from '@brawn/core';
import {
  Bold,
  Code,
  Italic,
  Link2,
  LockKeyhole,
  Quote,
  SendHorizontal,
  SmilePlus,
} from 'lucide-react';
import { Avatar } from './Avatar';
import { useToast } from '../lib/toast';

const EMOJIS = ['😀', '😄', '🎉', '👍', '🙌', '🔥', '💡', '✅', '👀', '❤️', '🚀', '☕'];

interface MentionState {
  start: number;
  end: number;
  query: string;
  index: number;
}

export function Composer({
  placeholder,
  onSend,
  members,
  compact = false,
  autoFocus = false,
  disabled = false,
  disabledReason,
  initialText = '',
}: {
  placeholder: string;
  onSend: (text: string) => void | Promise<void>;
  members: MemberView[];
  compact?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  initialText?: string;
}) {
  const [text, setText] = useState(initialText);
  const [sending, setSending] = useState(false);
  const [mention, setMention] = useState<MentionState | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingSelection = useRef<[number, number] | null>(null);
  const { notify } = useToast();

  const suggestions = mention
    ? members
        .filter((member) => {
          const q = mention.query.toLowerCase();
          return (
            q === '' ||
            member.handle.toLowerCase().includes(q) ||
            member.displayName.toLowerCase().includes(q)
          );
        })
        .slice(0, 6)
    : [];

  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const maxHeight = compact ? 148 : 220;
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
    if (pendingSelection.current) {
      const [start, end] = pendingSelection.current;
      pendingSelection.current = null;
      textarea.focus();
      textarea.setSelectionRange(start, end);
    }
  }, [text, compact]);

  if (disabled) {
    return (
      <div className={`composer-disabled ${compact ? 'composer-disabled--compact' : ''}`}>
        <LockKeyhole size={16} aria-hidden="true" />
        <span>{disabledReason ?? 'You cannot reply here right now.'}</span>
      </div>
    );
  }

  function refreshMention(value: string, caret: number, currentIndex = 0): void {
    const before = value.slice(0, caret);
    const match = /(?:^|\s)@([a-z0-9._-]*)$/.exec(before);
    if (!match) {
      setMention(null);
      return;
    }
    const query = match[1] ?? '';
    const start = caret - query.length - 1;
    const candidates = members.filter((member) => {
      const q = query.toLowerCase();
      return (
        q === '' ||
        member.handle.toLowerCase().includes(q) ||
        member.displayName.toLowerCase().includes(q)
      );
    });
    if (candidates.length === 0) {
      setMention(null);
      return;
    }
    setMention({ start, end: caret, query, index: Math.min(currentIndex, candidates.length - 1) });
  }

  function handleChange(event: ChangeEvent<HTMLTextAreaElement>): void {
    const value = event.target.value;
    const caret = event.target.selectionStart ?? value.length;
    setText(value);
    refreshMention(value, caret);
    setEmojiOpen(false);
  }

  function applyText(next: string, selectionStart: number, selectionEnd = selectionStart): void {
    pendingSelection.current = [selectionStart, selectionEnd];
    setText(next);
    setMention(null);
  }

  function insertMention(member: MemberView): void {
    if (!mention) return;
    const before = text.slice(0, mention.start);
    const after = text.slice(mention.end);
    const insertion = `@${member.handle} `;
    const caret = before.length + insertion.length;
    applyText(before + insertion + after, caret);
  }

  function wrapSelection(before: string, after: string, fallback: string, multiline = false): void {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? text.length;
    const end = textarea?.selectionEnd ?? text.length;
    const selected = text.slice(start, end);
    const content = selected || fallback;
    const open = multiline ? `${before}\n` : before;
    const close = multiline ? `\n${after}` : after;
    const next = text.slice(0, start) + open + content + close + text.slice(end);
    applyText(next, start + open.length, start + open.length + content.length);
  }

  function insertAtCursor(insertion: string): void {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? text.length;
    const end = textarea?.selectionEnd ?? text.length;
    const next = text.slice(0, start) + insertion + text.slice(end);
    applyText(next, start + insertion.length);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (event.nativeEvent.isComposing) return;
    if (mention && suggestions.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setMention({ ...mention, index: (mention.index + 1) % suggestions.length });
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setMention({
          ...mention,
          index: (mention.index - 1 + suggestions.length) % suggestions.length,
        });
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const member = suggestions[mention.index] ?? suggestions[0];
        if (member) insertMention(member);
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  }

  async function submit(): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await onSend(trimmed);
      pendingSelection.current = [0, 0];
      setText('');
      setMention(null);
      setEmojiOpen(false);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The message could not be sent.', 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={`composer-wrap ${compact ? 'composer-wrap--compact' : ''}`}>
      <form
        className={`composer ${compact ? 'composer--compact' : ''}`}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {mention && suggestions.length > 0 ? (
          <div className="mention-popover" role="listbox" aria-label="Mention a member">
            <p className="mention-popover__label">Mention someone</p>
            {suggestions.map((member, index) => (
              <button
                type="button"
                key={member.id}
                role="option"
                aria-selected={index === mention.index}
                className={`mention-option ${index === mention.index ? 'is-active' : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setMention({ ...mention, index })}
                onClick={() => insertMention(member)}
              >
                <Avatar member={member} size="sm" />
                <span className="mention-option__text">
                  <strong>{member.displayName}</strong>
                  <small>@{member.handle}</small>
                </span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="composer-toolbar" role="toolbar" aria-label="Message formatting">
          <button
            type="button"
            className="composer-tool"
            aria-label="Bold"
            title="Bold"
            onClick={() => wrapSelection('**', '**', 'bold text')}
          >
            <Bold size={15} />
          </button>
          <button
            type="button"
            className="composer-tool"
            aria-label="Italic"
            title="Italic"
            onClick={() => wrapSelection('*', '*', 'italic text')}
          >
            <Italic size={15} />
          </button>
          <button
            type="button"
            className="composer-tool"
            aria-label="Code"
            title="Code"
            onClick={() => wrapSelection('`', '`', 'code')}
          >
            <Code size={15} />
          </button>
          <button
            type="button"
            className="composer-tool"
            aria-label="Quote"
            title="Quote"
            onClick={() => {
              const textarea = textareaRef.current;
              const start = textarea?.selectionStart ?? 0;
              const lineStart = text.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
              applyText(
                `${text.slice(0, lineStart)}> ${text.slice(lineStart)}`,
                start + 2,
                (textarea?.selectionEnd ?? start) + 2,
              );
            }}
          >
            <Quote size={15} />
          </button>
          <button
            type="button"
            className="composer-tool"
            aria-label="Link"
            title="Link"
            onClick={() => wrapSelection('[', '](https://)', 'link text')}
          >
            <Link2 size={15} />
          </button>
          <span className="composer-toolbar__divider" aria-hidden="true" />
          <div className="emoji-control">
            <button
              type="button"
              className="composer-tool"
              aria-label="Insert emoji"
              title="Emoji"
              aria-expanded={emojiOpen}
              onClick={() => setEmojiOpen((open) => !open)}
            >
              <SmilePlus size={15} />
            </button>
            {emojiOpen ? (
              <div className="emoji-popover" role="menu" aria-label="Insert emoji">
                {EMOJIS.map((emoji) => (
                  <button
                    type="button"
                    key={emoji}
                    className="emoji-option"
                    aria-label={`Insert ${emoji}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      insertAtCursor(emoji);
                      setEmojiOpen(false);
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <span className="composer-toolbar__hint">Markdown supported</span>
        </div>

        <textarea
          ref={textareaRef}
          className="composer-input"
          value={text}
          rows={1}
          placeholder={placeholder}
          aria-label={placeholder}
          autoFocus={autoFocus}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onClick={(event) =>
            refreshMention(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)
          }
          onKeyUp={(event) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
              refreshMention(event.currentTarget.value, event.currentTarget.selectionStart ?? 0);
            }
          }}
        />

        <div className="composer-footer">
          <span className="composer-hint">
            <kbd>Enter</kbd> to send · <kbd>Shift</kbd> + <kbd>Enter</kbd> for a new line
          </span>
          <button
            type="submit"
            className="send-button"
            disabled={!text.trim() || sending}
            aria-label="Send message"
            title="Send message"
          >
            <SendHorizontal size={16} />
            <span>{sending ? 'Sending' : 'Send'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

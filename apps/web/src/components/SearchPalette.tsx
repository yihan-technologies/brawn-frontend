import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AtSign, CornerDownLeft, Hash, MessageSquareText, Search, X } from 'lucide-react';
import {
  getChannel,
  type BrawnSnapshot,
  type ThreadId,
} from '@brawn/core';
import { searchWorkspace, type SearchResult } from '../lib/search';
import { relativeTime } from '../lib/time';

export function SearchPalette({
  data,
  onClose,
  onSelectChannel,
  onSelectMember,
  onSelectMessage,
}: {
  data: BrawnSnapshot;
  onClose: () => void;
  onSelectChannel: (channelId: ThreadId) => void;
  onSelectMember: (memberId: ThreadId) => void;
  onSelectMessage: (target: { channelId: ThreadId; rootId: ThreadId; focusId?: ThreadId }) => void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const results = useMemo(() => searchWorkspace(data, query), [data, query]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    inputRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    document.getElementById(`search-option-${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex]);

  function choose(result: SearchResult | undefined): void {
    if (!result) return;
    if (result.kind === 'channel' && result.channelId) {
      onSelectChannel(result.channelId);
    } else if (result.kind === 'member' && result.memberId) {
      onSelectMember(result.memberId);
    } else if (result.kind === 'message' && result.channelId && result.threadRootId) {
      onSelectMessage({
        channelId: result.channelId,
        rootId: result.threadRootId,
        ...(result.messageId && result.messageId !== result.threadRootId ? { focusId: result.messageId } : {}),
      });
    }
    onClose();
  }

  let previousKind: SearchResult['kind'] | null = null;

  return createPortal(
    <div
      className="palette-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="command-palette" role="dialog" aria-modal="true" aria-label="Search Brawn">
        <div className="palette-input-row">
          <Search size={19} aria-hidden="true" />
          <input
            ref={inputRef}
            className="palette-input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                if (results.length > 0) setActiveIndex((index) => (index + 1) % results.length);
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                if (results.length > 0) setActiveIndex((index) => (index - 1 + results.length) % results.length);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose(results[activeIndex]);
              }
            }}
            placeholder="Search messages, channels and people…"
            aria-label="Search messages, channels and people"
            aria-controls="search-results"
            aria-activedescendant={results.length > 0 ? `search-option-${activeIndex}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {query ? (
            <button
              type="button"
              className="palette-clear"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <X size={15} />
            </button>
          ) : null}
          <kbd className="palette-esc">Esc</kbd>
        </div>

        <div className="palette-results" id="search-results" role="listbox" aria-label="Search results">
          {results.length === 0 ? (
            <div className="palette-empty">
              <span className="palette-empty__icon" aria-hidden="true">
                <Search size={22} />
              </span>
              <h2>No matches for “{query.trim()}”</h2>
              <p>Try a channel name, a person, or a phrase from a message. Search covers public channels in this workspace.</p>
            </div>
          ) : (
            results.map((result, index) => {
              const showGroup = result.kind !== previousKind;
              previousKind = result.kind;
              const channel =
                result.kind === 'message' && result.channelId ? getChannel(data, result.channelId) : undefined;
              const thread = result.kind === 'message' && result.messageId ? data.threads[result.messageId] : undefined;
              const messageTime =
                thread?.contentType === 'brawn.message.1'
                  ? {
                      createdAt: thread.createdAt,
                      edited: Boolean(thread.updatedAt && thread.updatedAt !== thread.createdAt),
                    }
                  : undefined;
              return (
                <div key={result.id}>
                  {showGroup ? (
                    <p className="palette-group-label">
                      {result.kind === 'channel' ? 'Channels' : result.kind === 'member' ? 'People' : 'Messages'}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    id={`search-option-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className={`palette-item ${index === activeIndex ? 'is-active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => choose(result)}
                  >
                    <span className={`palette-item__icon palette-item__icon--${result.kind}`} aria-hidden="true">
                      {result.kind === 'channel' ? (
                        <Hash size={17} />
                      ) : result.kind === 'member' ? (
                        <AtSign size={17} />
                      ) : (
                        <MessageSquareText size={17} />
                      )}
                    </span>
                    <span className="palette-item__body">
                      <span className="palette-item__title">
                        <strong>
                          {result.kind === 'message'
                            ? `${result.title} in #${channel?.name ?? 'channel'}`
                            : result.title}
                        </strong>
                        {result.kind === 'channel' && result.notJoined ? (
                          <span className="pill pill--soft">Not joined</span>
                        ) : null}
                        {messageTime ? (
                          <span className="palette-item__time">
                            {messageTime.edited ? 'edited · ' : ''}
                            {relativeTime(messageTime.createdAt)}
                          </span>
                        ) : null}
                      </span>
                      <span className="palette-item__subtitle">{result.subtitle}</span>
                    </span>
                    {index === activeIndex ? (
                      <span className="palette-item__enter" aria-hidden="true">
                        <CornerDownLeft size={14} />
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <footer className="palette-footer">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to navigate
          </span>
          <span>
            <kbd>↵</kbd> to open
          </span>
          <span>
            <kbd>esc</kbd> to close
          </span>
          <span className="palette-footer__hint">Search public channels, people and message threads</span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

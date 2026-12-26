import { useEffect, useMemo, useRef } from 'react';
import {
  type ChannelView as ChannelViewModel,
  type MemberView,
  type MessageView,
  type ThreadId,
} from '@brawn/core';
import { Hash, Info, LogIn, Search, Users } from 'lucide-react';
import { AvatarStack } from './Avatar';
import { Composer } from './Composer';
import { MessageItem } from './MessageItem';
import { useBrawnStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { formatDay } from '../lib/time';

export function ChannelPanel({
  channel,
  messages,
  members,
  currentMember,
  onOpenThread,
  onOpenChannelDetails,
  onOpenSearch,
  onOpenProfile,
}: {
  channel: ChannelViewModel;
  messages: MessageView[];
  members: MemberView[];
  currentMember: MemberView;
  onOpenThread: (rootId: ThreadId) => void;
  onOpenChannelDetails: () => void;
  onOpenSearch: () => void;
  onOpenProfile: (member: MemberView) => void;
}) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const endRef = useRef<HTMLDivElement>(null);
  const channelMembers = useMemo(
    () =>
      channel.memberIds
        .map((id) => members.find((member) => member.id === id))
        .filter((member): member is MemberView => Boolean(member)),
    [channel.memberIds, members],
  );

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [channel.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    if (!channel.joined) return undefined;
    const timer = window.setTimeout(() => {
      try {
        void Promise.resolve(store.markChannelRead(channel.id)).catch(() => undefined);
      } catch {
        // A concurrent channel change is harmless; the next view will retry.
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [channel.id, channel.joined, messages.length, store]);

  async function join(): Promise<void> {
    try {
      await store.joinChannel(channel.id);
      notify(`You joined #${channel.name}.`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not join this channel.', 'error');
    }
  }

  async function send(text: string): Promise<void> {
    await store.sendMessage({ channelId: channel.id, text });
    window.setTimeout(() => endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }), 30);
  }

  let previousDayKey = '';

  return (
    <section className="channel-panel" aria-label={`Channel ${channel.name}`}>
      <header className="channel-header">
        <div className="channel-header__main">
          <div className="channel-title-line">
            <span className="channel-title-icon" aria-hidden="true">
              <Hash size={18} />
            </span>
            <h1 className="channel-title">{channel.name}</h1>
            <button
              type="button"
              className="icon-button icon-button--subtle"
              onClick={onOpenChannelDetails}
              aria-label={`About #${channel.name}`}
              title="Channel details"
            >
              <Info size={16} />
            </button>
          </div>
          <p className="channel-topic" title={channel.purpose || channel.topic}>
            {channel.topic || 'No topic yet — set one from channel details.'}
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="header-search-button"
            onClick={onOpenSearch}
            aria-label="Search workspace"
            title="Search workspace (⌘K)"
          >
            <Search size={15} />
            <span>Search</span>
            <kbd>⌘K</kbd>
          </button>
          <button
            type="button"
            className="members-button"
            onClick={onOpenChannelDetails}
            aria-label={`${channel.memberCount} channel members. Open channel details`}
            title="Channel details and members"
          >
            <Users size={15} />
            {channelMembers.length > 0 ? (
              <AvatarStack members={channelMembers} max={3} size="sm" showExtra={false} />
            ) : (
              <span>No members</span>
            )}
            <span className="members-button__count">{channel.memberCount}</span>
          </button>
        </div>
      </header>

      {!channel.joined ? (
        <div className="join-banner" role="status">
          <div className="join-banner__text">
            <span className="join-banner__dot" aria-hidden="true" />
            <div>
              <strong>You’re previewing a public channel</strong>
              <p>Join to post messages and get mentions in your Activity.</p>
            </div>
          </div>
          <button type="button" className="primary-button primary-button--small" onClick={() => void join()}>
            <LogIn size={15} /> Join channel
          </button>
        </div>
      ) : null}

      <div className="messages-scroll">
        {messages.length === 0 ? (
          <div className="channel-empty">
            <div className="channel-empty__icon" aria-hidden="true">
              <Hash size={30} />
            </div>
            <p className="eyebrow">A fresh channel</p>
            <h2>Welcome to #{channel.name}</h2>
            <p>
              {channel.purpose ||
                channel.topic ||
                'This is the very beginning of the channel. Start the conversation.'}
            </p>
          </div>
        ) : (
          <div className="messages">
            {messages.map((message) => {
              const date = new Date(message.createdAt);
              const dayKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
              const newDay = dayKey !== previousDayKey;
              previousDayKey = dayKey;
              return (
                <div key={message.id}>
                  {newDay ? (
                    <div className="date-divider" role="separator">
                      <span>{formatDay(message.createdAt)}</span>
                    </div>
                  ) : null}
                  <MessageItem
                    message={message}
                    currentMember={currentMember}
                    members={members}
                    onOpenThread={(root) => onOpenThread(root.id)}
                    onOpenProfile={onOpenProfile}
                  />
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
      </div>

      {channel.joined ? (
        <Composer
          key={channel.id}
          placeholder={`Message #${channel.name}`}
          onSend={send}
          members={members}
        />
      ) : null}
    </section>
  );
}

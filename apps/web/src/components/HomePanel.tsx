import {
  AtSign,
  Bell,
  Cable,
  CheckCheck,
  Hash,
  MessageSquarePlus,
  MessageSquareText,
  Plus,
  Search,
  Server,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  getChannels,
  getMembers,
  getNotifications,
  getThreadSummaries,
  getTotalUnreadChannelCount,
  getUnreadNotificationCount,
  type BrawnSnapshot,
  type ChannelView,
  type MemberView,
  type NotificationView,
  type ThreadId,
  type ThreadSummary,
} from '@brawn/core';
import { Avatar, AvatarStack } from './Avatar';
import { plainTextPreview } from './Markdown';
import { ThreadSummaryList } from './ThreadsPanel';
import { greetingFor, relativeTime } from '../lib/time';

export function HomePanel({
  data,
  currentMember,
  onOpenChannel,
  onOpenThread,
  onOpenNotification,
  onCreateChannel,
  onInvite,
  onOpenSearch,
  onOpenProfile,
  onOpenActivity,
  onOpenThreads,
  mode,
  liveComunitiID,
  onOpenConnection,
}: {
  data: BrawnSnapshot;
  currentMember: MemberView;
  onOpenChannel: (channel: ChannelView) => void;
  onOpenThread: (summary: ThreadSummary) => void;
  onOpenNotification: (notification: NotificationView) => void;
  onCreateChannel: () => void;
  onInvite: () => void;
  onOpenSearch: () => void;
  onOpenProfile: (member: MemberView) => void;
  onOpenActivity: () => void;
  onOpenThreads: () => void;
  mode: 'demo' | 'live';
  liveComunitiID?: string;
  onOpenConnection: () => void;
}) {
  const channels = getChannels(data);
  const joinedChannels = channels.filter((channel) => channel.joined);
  const unreadChannels = channels.filter((channel) => channel.unreadCount > 0);
  const members = getMembers(data);
  const notifications = getNotifications(data);
  const unreadNotifications = notifications.filter((notification) => !notification.read);
  const summaries = getThreadSummaries(data);
  const activeSummaries = summaries.filter((summary) => summary.root.replyCount > 0);
  const threadCount = Object.values(data.threads).filter((thread) => thread.contentType === 'brawn.message.1').length;
  const unreadTotal = getUnreadNotificationCount(data) + getTotalUnreadChannelCount(data);
  const firstName = currentMember.displayName.split(' ')[0] ?? currentMember.displayName;

  return (
    <section className="panel-page home-panel" aria-label="Home">
      <div className="home-scroll">
        <header className="home-hero">
          <div>
            <p className="eyebrow">{greetingFor()}, {firstName}</p>
            <h1>Here’s what moved while you were away.</h1>
            <p className="home-hero__lede">
              Brawn keeps every idea in its own thread, so the workspace stays readable even when the conversation goes deep.
            </p>
            <div className="home-hero__actions">
              <button type="button" className="primary-button" onClick={onCreateChannel}>
                <Plus size={16} /> Create a channel
              </button>
              <button type="button" className="secondary-button" onClick={onInvite}>
                <UserPlus size={16} /> Invite people
              </button>
              <button type="button" className="ghost-button" onClick={onOpenSearch}>
                <Search size={16} /> Jump to anything <kbd>⌘K</kbd>
              </button>
            </div>
          </div>
          <div className="home-hero__mark" aria-hidden="true">
            <span className="home-hero__mark-core">B</span>
            <span className="home-hero__orbit home-hero__orbit--one" />
            <span className="home-hero__orbit home-hero__orbit--two" />
            <span className="home-hero__orbit home-hero__orbit--three" />
          </div>
        </header>

        <div className="home-grid">
          <div className="home-main">
            <section className="home-card" aria-labelledby="catch-up-title">
              <header className="home-card__header">
                <div>
                  <h2 id="catch-up-title">Catch up</h2>
                  <p>{unreadTotal > 0 ? `${unreadTotal} things are waiting for your attention.` : 'You’re all caught up.'}</p>
                </div>
                <button type="button" className="text-button" onClick={onOpenActivity}>
                  Open Activity
                </button>
              </header>

              {unreadNotifications.length > 0 ? (
                <div className="home-notifications">
                  {unreadNotifications.slice(0, 3).map((notification) => (
                    <button
                      type="button"
                      key={notification.id}
                      className="home-notification"
                      onClick={() => onOpenNotification(notification)}
                    >
                      <span className="home-notification__icon" aria-hidden="true">
                        {notification.kind === 'mention' ? <AtSign size={14} /> : <MessageSquareText size={14} />}
                      </span>
                      <span className="home-notification__body">
                        <strong>
                          {notification.actor?.displayName ?? 'Someone'}{' '}
                          {notification.kind === 'mention' ? 'mentioned you' : 'replied to your thread'} in #
                          {notification.channelName ?? 'channel'}
                        </strong>
                        <span>{notification.preview}</span>
                      </span>
                      <time dateTime={notification.createdAt}>{relativeTime(notification.createdAt)}</time>
                    </button>
                  ))}
                </div>
              ) : null}

              {unreadChannels.length > 0 ? (
                <div className="home-unread-channels">
                  {unreadChannels.map((channel) => (
                    <button
                      type="button"
                      key={channel.id}
                      className="home-channel-pill"
                      onClick={() => onOpenChannel(channel)}
                    >
                      <Hash size={13} aria-hidden="true" />
                      <span>{channel.name}</span>
                      <span className="unread-badge">{channel.unreadCount}</span>
                    </button>
                  ))}
                </div>
              ) : null}

              {unreadTotal === 0 ? (
                <div className="home-caught-up">
                  <span className="home-caught-up__icon" aria-hidden="true">
                    <CheckCheck size={19} />
                  </span>
                  <div>
                    <strong>Inbox zero. Nicely done.</strong>
                    <p>Pick a channel below or start a new thread when you’re ready.</p>
                  </div>
                </div>
              ) : null}
            </section>

            <section className="home-card" aria-labelledby="threads-motion-title">
              <header className="home-card__header">
                <div>
                  <h2 id="threads-motion-title">Threads in motion</h2>
                  <p>Conversations you’re part of, most recently active first.</p>
                </div>
                <button type="button" className="text-button" onClick={onOpenThreads}>
                  View all
                </button>
              </header>
              {activeSummaries.length > 0 ? (
                <ThreadSummaryList summaries={activeSummaries} onOpenThread={onOpenThread} limit={3} />
              ) : (
                <div className="home-empty-line">
                  <MessageSquareText size={18} aria-hidden="true" />
                  <span>Start a thread by replying to any message in a channel.</span>
                </div>
              )}
            </section>

            <section className="home-card" aria-labelledby="channels-title">
              <header className="home-card__header">
                <div>
                  <h2 id="channels-title">Your channels</h2>
                  <p>{joinedChannels.length} joined · {channels.length - joinedChannels.length} to discover</p>
                </div>
                <button type="button" className="text-button" onClick={onCreateChannel}>
                  <MessageSquarePlus size={14} /> New channel
                </button>
              </header>
              <div className="home-channel-grid">
                {joinedChannels.map((channel) => (
                  <button
                    type="button"
                    key={channel.id}
                    className="home-channel-card"
                    onClick={() => onOpenChannel(channel)}
                  >
                    <span className="home-channel-card__top">
                      <span className="home-channel-card__hash" aria-hidden="true">
                        <Hash size={15} />
                      </span>
                      <strong>{channel.name}</strong>
                      {channel.unreadCount > 0 ? (
                        <span className="unread-badge">{channel.unreadCount}</span>
                      ) : null}
                    </span>
                    <span className="home-channel-card__topic">
                      {channel.topic || 'A quiet channel, for now.'}
                    </span>
                    <span className="home-channel-card__meta">
                      {channel.memberCount} members
                      {channel.latestActivityAt ? ` · active ${relativeTime(channel.latestActivityAt)}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>

          <aside className="home-aside">
            <section className="home-card home-stats" aria-label="Workspace at a glance">
              <div className="home-stat">
                <span className="home-stat__icon"><Users size={16} /></span>
                <strong>{members.length}</strong>
                <small>people</small>
              </div>
              <div className="home-stat">
                <span className="home-stat__icon"><Hash size={16} /></span>
                <strong>{channels.length}</strong>
                <small>channels</small>
              </div>
              <div className="home-stat">
                <span className="home-stat__icon"><MessageSquareText size={16} /></span>
                <strong>{threadCount}</strong>
                <small>message threads</small>
              </div>
              <div className="home-stat">
                <span className="home-stat__icon"><Bell size={16} /></span>
                <strong>{unreadTotal}</strong>
                <small>to catch up</small>
              </div>
            </section>

            <section className="home-card thread-native-card">
              <header className="home-card__header">
                <div>
                  <h2>Threads all the way down</h2>
                  <p>Everything is a thread or a link — including this workspace.</p>
                </div>
              </header>
              <pre className="thread-tree" aria-label="Brawn data model example">
{`Org root
├─ Channels
│  └─ #design-critique
│     └─ Message
│        └─ Reply
│           └─ Reply
├─ Members
└─ Notifications
   └─ Your inbox
      └─ Mention → message`}
              </pre>
              <div className="thread-native-card__links">
                <span><FlameInline /> Likes are links</span>
                <span><AtSign size={12} aria-hidden="true" /> Mentions are links</span>
              </div>
            </section>

            <section className="home-card members-card">
              <header className="home-card__header">
                <div>
                  <h2>People</h2>
                  <p>Say hello or check what everyone’s up to.</p>
                </div>
                <AvatarStack members={members} max={4} size="sm" />
              </header>
              <div className="home-people">
                {members.slice(0, 5).map((member) => (
                  <button
                    type="button"
                    key={member.id}
                    className="home-person"
                    onClick={() => onOpenProfile(member)}
                  >
                    <Avatar member={member} size="md" showStatus />
                    <span className="home-person__text">
                      <strong>
                        {member.displayName}
                        {member.isCurrent ? <span className="pill pill--soft">You</span> : null}
                      </strong>
                      <small>{member.status?.text ? `${member.status.emoji ?? ''} ${member.status.text}` : member.title || `@${member.handle}`}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section className={`home-card backend-card ${mode === 'live' ? 'backend-card--live' : ''}`}>
              <div className="backend-card__head">
                <span className="backend-card__icon" aria-hidden="true">
                  <Cable size={18} />
                </span>
                <div>
                  <h2>{mode === 'live' ? 'Live on Comunitis' : 'Local preview workspace'}</h2>
                  <p>
                    {mode === 'live'
                      ? `Reads and writes are going to Comuniti ${liveComunitiID ?? '—'}. Other connected clients update through subscriptions.`
                      : 'You are exploring a seeded workspace stored only in this browser. Connect a Comunitis node for real, shared data.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className={mode === 'live' ? 'secondary-button secondary-button--small' : 'primary-button primary-button--small'}
                onClick={onOpenConnection}
              >
                <Cable size={14} /> {mode === 'live' ? 'Connection details' : 'Connect live Comunitis'}
              </button>
            </section>

            <section className="home-card public-note">
              <span className="public-note__icon" aria-hidden="true">
                <ShieldCheck size={19} />
              </span>
              <div>
                <h2>Public by design — for now</h2>
                <p>
                  Every channel in this release is visible to workspace members. Private channels and DMs arrive only
                  with a real, server-enforced privacy boundary.
                </p>
              </div>
            </section>

            <div className="home-server-note">
              <Server size={13} aria-hidden="true" />
              <span>Running locally on Brawn’s thread contract. <button type="button" className="text-button text-button--inline" onClick={onInvite}>Share the workspace</button></span>
            </div>
          </aside>
        </div>
      </div>
    </section>
  );
}

function FlameInline() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  );
}

export function LaterPanel() {
  return (
    <section className="panel-page" aria-label="Later">
      <header className="panel-header">
        <div>
          <p className="eyebrow">Saved for later</p>
          <h1 className="panel-title">Later</h1>
          <p className="panel-subtitle">A quiet place for messages you want to come back to.</p>
        </div>
      </header>
      <div className="empty-state empty-state--tall">
        <div className="empty-state__icon">
          <Bell size={26} aria-hidden="true" />
        </div>
        <h2>Not in this release</h2>
        <p>
          Saving messages is on the public <code>FEATURES.md</code> checklist and will arrive with the next parity
          batch. Nothing is hidden here — there just isn’t a save link in the current package yet.
        </p>
      </div>
    </section>
  );
}

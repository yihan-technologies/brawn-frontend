import { useState } from 'react';
import {
  AtSign,
  BellRing,
  CheckCheck,
  Hash,
  MessageSquareReply,
  Search,
} from 'lucide-react';
import {
  getNotifications,
  getUnreadNotificationCount,
  type BrawnSnapshot,
  type MemberView,
  type NotificationView,
} from '@brawn/core';
import { Avatar } from './Avatar';
import { useBrawnStore } from '../lib/store';
import { useToast } from '../lib/toast';
import { relativeTime } from '../lib/time';

export function ActivityPanel({
  data,
  onOpenNotification,
  onOpenSearch,
}: {
  data: BrawnSnapshot;
  currentMember: MemberView;
  onOpenNotification: (notification: NotificationView) => void;
  onOpenSearch: () => void;
}) {
  const store = useBrawnStore();
  const { notify } = useToast();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const notifications = getNotifications(data);
  const unreadCount = getUnreadNotificationCount(data);
  const visible = filter === 'unread' ? notifications.filter((item) => !item.read) : notifications;

  async function open(notification: NotificationView): Promise<void> {
    if (!notification.read) {
      try {
        await store.markNotificationRead(notification.id);
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not mark the notification read.', 'error');
      }
    }
    onOpenNotification(notification);
  }

  async function toggleRead(notification: NotificationView): Promise<void> {
    try {
      await store.markNotificationRead(notification.id, !notification.read);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the notification.', 'error');
    }
  }

  async function markAllRead(): Promise<void> {
    try {
      for (const notification of notifications) {
        if (!notification.read) await store.markNotificationRead(notification.id, true);
      }
      notify('You’re all caught up.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not mark everything read.', 'error');
    }
  }

  return (
    <section className="panel-page" aria-label="Activity">
      <header className="panel-header">
        <div>
          <p className="eyebrow">Notifications</p>
          <h1 className="panel-title">Activity</h1>
          <p className="panel-subtitle">
            Mentions and replies land in your notification thread. Read one, and it stays read across your devices.
          </p>
        </div>
        <div className="panel-header__actions">
          <button type="button" className="icon-button" onClick={onOpenSearch} aria-label="Search workspace">
            <Search size={18} />
          </button>
        </div>
      </header>

      <div className="panel-toolbar">
        <div className="tabs" role="tablist" aria-label="Notification filters">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`tab ${filter === 'all' ? 'is-active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All <span className="tab__count">{notifications.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'unread'}
            className={`tab ${filter === 'unread' ? 'is-active' : ''}`}
            onClick={() => setFilter('unread')}
          >
            Unread <span className="tab__count">{unreadCount}</span>
          </button>
        </div>
        <button
          type="button"
          className="secondary-button secondary-button--small"
          onClick={() => void markAllRead()}
          disabled={unreadCount === 0}
        >
          <CheckCheck size={15} /> Mark all read
        </button>
      </div>

      {visible.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__icon">
            <BellRing size={26} aria-hidden="true" />
          </div>
          <h2>{filter === 'unread' ? 'Inbox zero' : 'Nothing here yet'}</h2>
          <p>
            {filter === 'unread'
              ? 'No unread mentions or replies. New activity will appear here as it happens.'
              : 'When someone mentions you or replies in your threads, you’ll find it here.'}
          </p>
        </div>
      ) : (
        <div className="activity-list">
          {visible.map((notification) => {
            const kindIcon =
              notification.kind === 'mention' ? (
                <AtSign size={11} />
              ) : notification.kind === 'reply' ? (
                <MessageSquareReply size={11} />
              ) : (
                <Hash size={11} />
              );
            const sentence =
              notification.kind === 'mention' ? (
                <>
                  <strong>{notification.actor?.displayName ?? 'Someone'}</strong> mentioned you in{' '}
                  <strong>#{notification.channelName ?? 'channel'}</strong>
                </>
              ) : notification.kind === 'reply' ? (
                <>
                  <strong>{notification.actor?.displayName ?? 'Someone'}</strong> replied in a thread in{' '}
                  <strong>#{notification.channelName ?? 'channel'}</strong>
                </>
              ) : (
                <>
                  New activity in <strong>#{notification.channelName ?? 'channel'}</strong>
                </>
              );
            return (
              <article
                key={notification.id}
                className={`activity-row ${notification.read ? '' : 'is-unread'}`}
              >
                <button
                  type="button"
                  className="activity-main"
                  onClick={() => void open(notification)}
                  aria-label={`Open notification: ${sentence}`}
                >
                  <span className="activity-avatar">
                    {notification.actor ? (
                      <Avatar member={notification.actor} size="md" />
                    ) : (
                      <span className="avatar avatar--md avatar--slate" aria-hidden="true">
                        <Hash size={16} />
                      </span>
                    )}
                    <span className={`activity-kind activity-kind--${notification.kind}`} aria-hidden="true">
                      {kindIcon}
                    </span>
                  </span>
                  <span className="activity-content">
                    <span className="activity-sentence">{sentence}</span>
                    {notification.preview ? (
                      <span className="activity-preview">{notification.preview}</span>
                    ) : null}
                    <span className="activity-meta">
                      <time dateTime={notification.createdAt}>{relativeTime(notification.createdAt)}</time>
                      <span aria-hidden="true">·</span>
                      <span>{notification.kind === 'mention' ? 'Mention' : notification.kind === 'reply' ? 'Reply' : 'Channel'}</span>
                    </span>
                  </span>
                  {!notification.read ? <span className="unread-dot" aria-label="Unread" /> : null}
                </button>
                <button
                  type="button"
                  className="activity-read-toggle"
                  onClick={() => void toggleRead(notification)}
                  aria-label={notification.read ? 'Mark as unread' : 'Mark as read'}
                  title={notification.read ? 'Mark as unread' : 'Mark as read'}
                >
                  {notification.read ? <span className="read-check">✓</span> : <span className="read-dot-button" />}
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

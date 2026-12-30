import type { ChannelView, MemberView, ThreadId } from '@brawn/core';
import {
  Bell,
  Clock3,
  Hash,
  Home,
  MessagesSquare,
  Moon,
  Plus,
  RadioTower,
  Search,
  Settings2,
  Sun,
  X,
} from 'lucide-react';
import type { Route } from '../lib/router';
import { Avatar } from './Avatar';
import type { Theme } from '../lib/theme';

function RailItem({
  label,
  active,
  badge,
  onClick,
}: {
  label: string;
  active: boolean;
  badge?: number;
  onClick: () => void;
}) {
  const Icon =
    label === 'Home'
      ? Home
      : label === 'Activity'
        ? Bell
        : label === 'Threads'
          ? MessagesSquare
          : label === 'Settings'
            ? Settings2
            : Clock3;
  return (
    <button
      type="button"
      className={`rail-item ${active ? 'is-active' : ''}`}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      title={label}
      onClick={onClick}
    >
      <span className="rail-item__icon">
        <Icon size={20} aria-hidden="true" />
        {badge && badge > 0 ? <span className="rail-badge">{badge > 99 ? '99+' : badge}</span> : null}
      </span>
      <span className="rail-item__label">{label}</span>
    </button>
  );
}

export function WorkspaceRail({
  route,
  unreadActivity,
  currentMember,
  theme,
  live,
  onNavigate,
  onCreateChannel,
  onOpenProfile,
  onOpenConnection,
  onToggleTheme,
}: {
  route: Route;
  unreadActivity: number;
  currentMember: MemberView;
  theme: Theme;
  live: boolean;
  onNavigate: (route: Route) => void;
  onCreateChannel: () => void;
  onOpenProfile: (member: MemberView) => void;
  onOpenConnection: () => void;
  onToggleTheme: () => void;
}) {
  return (
    <nav className="workspace-rail" aria-label="Workspace navigation">
      <button type="button" className="rail-brand" onClick={() => onNavigate({ name: 'home' })} aria-label="Brawn home">
        <img src="/brawn-mark.svg" alt="" width={36} height={36} />
      </button>

      <div className="rail-nav">
        <RailItem label="Home" active={route.name === 'home'} onClick={() => onNavigate({ name: 'home' })} />
        <RailItem
          label="Activity"
          active={route.name === 'activity'}
          badge={unreadActivity}
          onClick={() => onNavigate({ name: 'activity' })}
        />
        <RailItem label="Threads" active={route.name === 'threads'} onClick={() => onNavigate({ name: 'threads' })} />
        <RailItem label="Later" active={route.name === 'later'} onClick={() => onNavigate({ name: 'later' })} />
        <RailItem label="Settings" active={route.name === 'settings'} onClick={() => onNavigate({ name: 'settings', tab: 'permissions' })} />
      </div>

      <div className="rail-spacer" />

      <div className="rail-footer">
        <button
          type="button"
          className={`rail-tool rail-tool--live ${live ? 'is-live' : ''}`}
          onClick={onOpenConnection}
          aria-label={live ? 'Live Comunitis connection' : 'Connect a live Comunitis node'}
          title={live ? 'Live on Comunitis' : 'Connect live Comunitis'}
        >
          <RadioTower size={18} />
          {live ? <span className="rail-live-dot" aria-hidden="true" /> : null}
        </button>
        <button
          type="button"
          className="rail-tool"
          onClick={onCreateChannel}
          aria-label="Create a channel"
          title="Create a channel"
        >
          <Plus size={19} />
        </button>
        <button
          type="button"
          className="rail-tool"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button
          type="button"
          className="rail-avatar"
          onClick={() => onOpenProfile(currentMember)}
          aria-label={`Open your profile (${currentMember.displayName})`}
          title="Your profile"
        >
          <Avatar member={currentMember} size="sm" />
        </button>
      </div>
    </nav>
  );
}

export function ChannelSidebar({
  orgName,
  subtitle,
  channels,
  currentMember,
  activeChannelId,
  open,
  onClose,
  onSelectChannel,
  onCreateChannel,
  onHome,
  onOpenSearch,
  onOpenProfile,
}: {
  orgName: string;
  subtitle: string;
  channels: ChannelView[];
  currentMember: MemberView;
  activeChannelId?: ThreadId;
  open: boolean;
  onClose: () => void;
  onSelectChannel: (channel: ChannelView) => void;
  onCreateChannel: () => void;
  onHome: () => void;
  onOpenSearch: () => void;
  onOpenProfile: (member: MemberView) => void;
}) {
  const joined = channels.filter((channel) => channel.joined);
  const discover = channels.filter((channel) => !channel.joined);

  return (
    <aside className={`channel-sidebar ${open ? 'is-open' : ''}`} aria-label="Channels and workspace">
      <div className="workspace-switcher">
        <button type="button" className="workspace-switcher__button" onClick={onHome}>
          <span className="workspace-switcher__mark" aria-hidden="true">B</span>
          <span className="workspace-switcher__text">
            <strong>{orgName}</strong>
            <small>{subtitle}</small>
          </span>
        </button>
        <button type="button" className="icon-button sidebar-close" onClick={onClose} aria-label="Close navigation">
          <X size={18} />
        </button>
      </div>

      <div className="sidebar-scroll">
        <button type="button" className="sidebar-search" onClick={onOpenSearch}>
          <Search size={15} aria-hidden="true" />
          <span>Jump to anything</span>
          <kbd>⌘K</kbd>
        </button>

        <section className="sidebar-section" aria-labelledby="sidebar-channels-heading">
          <div className="section-heading">
            <h2 id="sidebar-channels-heading">Channels</h2>
            <button
              type="button"
              className="section-add"
              onClick={onCreateChannel}
              aria-label="Create a channel"
              title="Create a channel"
            >
              <Plus size={15} />
            </button>
          </div>
          <div className="channel-list">
            {joined.map((channel) => (
              <button
                type="button"
                key={channel.id}
                className={`channel-row ${channel.id === activeChannelId ? 'is-active' : ''} ${
                  channel.unreadCount > 0 ? 'has-unread' : ''
                }`}
                aria-current={channel.id === activeChannelId ? 'page' : undefined}
                onClick={() => {
                  onSelectChannel(channel);
                  onClose();
                }}
              >
                <Hash size={15} className="channel-row__hash" aria-hidden="true" />
                <span className="channel-row__name">{channel.name}</span>
                {channel.unreadCount > 0 ? (
                  <span className="unread-badge" aria-label={`${channel.unreadCount} unread`}>
                    {channel.unreadCount}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </section>

        {discover.length > 0 ? (
          <section className="sidebar-section sidebar-section--discover" aria-labelledby="sidebar-discover-heading">
            <div className="section-heading">
              <h2 id="sidebar-discover-heading">Discover</h2>
              <span className="section-hint">Public channels</span>
            </div>
            <div className="channel-list">
              {discover.map((channel) => (
                <button
                  type="button"
                  key={channel.id}
                  className={`channel-row channel-row--discover ${
                    channel.id === activeChannelId ? 'is-active' : ''
                  }`}
                  aria-current={channel.id === activeChannelId ? 'page' : undefined}
                  onClick={() => {
                    onSelectChannel(channel);
                    onClose();
                  }}
                >
                  <Hash size={15} className="channel-row__hash" aria-hidden="true" />
                  <span className="channel-row__name">{channel.name}</span>
                  <span className="channel-row__preview">Preview</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div className="sidebar-note">
          <span className="sidebar-note__mark" aria-hidden="true">↳</span>
          <p>
            <strong>Everything here is a thread.</strong> Likes and mentions are links, so any client can follow the
            same map.
          </p>
        </div>
      </div>

      <div className="sidebar-footer">
        <button
          type="button"
          className="member-footer"
          onClick={() => onOpenProfile(currentMember)}
          aria-label="Open your profile"
        >
          <Avatar member={currentMember} size="md" showStatus />
          <span className="member-footer__text">
            <strong>{currentMember.displayName}</strong>
            <small>{currentMember.status?.text ?? `@${currentMember.handle}`}</small>
          </span>
          <span className="member-footer__action">Profile</span>
        </button>
      </div>
    </aside>
  );
}

export function MobileTopbar({
  title,
  onOpenMenu,
  onOpenSearch,
  theme,
  onToggleTheme,
}: {
  title: string;
  onOpenMenu: () => void;
  onOpenSearch: () => void;
  theme: Theme;
  onToggleTheme: () => void;
}) {
  return (
    <header className="mobile-topbar">
      <button type="button" className="icon-button" onClick={onOpenMenu} aria-label="Open navigation">
        <span className="hamburger" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </button>
      <span className="mobile-topbar__title">{title}</span>
      <div className="mobile-topbar__actions">
        <button type="button" className="icon-button" onClick={onOpenSearch} aria-label="Search workspace">
          <Search size={18} />
        </button>
        <button
          type="button"
          className="icon-button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
      </div>
    </header>
  );
}

export function MobileBottomNav({
  route,
  unreadActivity,
  onNavigate,
}: {
  route: Route;
  unreadActivity: number;
  onNavigate: (route: Route) => void;
}) {
  const items: Array<{ label: string; route: Route; icon: typeof Home; badge?: number; active: boolean }> = [
    { label: 'Home', route: { name: 'home' }, icon: Home, active: route.name === 'home' },
    { label: 'Activity', route: { name: 'activity' }, icon: Bell, badge: unreadActivity, active: route.name === 'activity' },
    { label: 'Threads', route: { name: 'threads' }, icon: MessagesSquare, active: route.name === 'threads' },
    { label: 'Later', route: { name: 'later' }, icon: Clock3, active: route.name === 'later' },
  ];
  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            type="button"
            key={item.label}
            className={`mobile-nav-item ${item.active ? 'is-active' : ''}`}
            aria-current={item.active ? 'page' : undefined}
            onClick={() => onNavigate(item.route)}
          >
            <span className="mobile-nav-item__icon">
              <Icon size={20} aria-hidden="true" />
              {item.badge && item.badge > 0 ? <span className="rail-badge">{item.badge > 99 ? '99+' : item.badge}</span> : null}
            </span>
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

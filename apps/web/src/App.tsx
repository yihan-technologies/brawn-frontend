import { useEffect, useMemo, useState } from 'react';
import {
  getChannel,
  getChannelMessages,
  getChannels,
  getCurrentMember,
  getMembers,
  getOrg,
  getThread,
  getUnreadNotificationCount,
  seedIds,
  type ChannelView,
  type MemberView,
  type NotificationView,
  type ThreadId,
  type ThreadSummary,
} from '@brawn/core';
import { ActivityPanel } from './components/ActivityPanel';
import { ChannelDetailsModal } from './components/ChannelDetailsModal';
import { ChannelPanel } from './components/ChannelPanel';
import { ConnectionModal } from './components/ConnectionModal';
import { CreateChannelModal } from './components/CreateChannelModal';
import { HomePanel, LaterPanel } from './components/HomePanel';
import { InviteModal } from './components/InviteModal';
import { LandingPage } from './components/LandingPage';
import { MobileBottomNav, MobileTopbar, ChannelSidebar, WorkspaceRail } from './components/Navigation';
import { ProfileModal } from './components/ProfileModal';
import { SearchPalette } from './components/SearchPalette';
import { SettingsPage, type SettingsTab } from './components/SettingsPage';
import { SignupPage } from './components/SignupPage';
import { ThreadPane } from './components/ThreadPane';
import { ThreadsPanel, threadLocation } from './components/ThreadsPanel';
import { Toasts } from './components/Toasts';
import { useHashRoute, type Route } from './lib/router';
import { useBrawnSnapshot, useBrawnStore, useBrawnWorkspace } from './lib/store';
import { applyTheme, initialTheme, type Theme } from './lib/theme';
import { useToast } from './lib/toast';

export function App() {
  const data = useBrawnSnapshot();
  const store = useBrawnStore();
  const { mode, live } = useBrawnWorkspace();
  const { notify } = useToast();

  const channels = useMemo(() => getChannels(data), [data]);
  const members = useMemo(() => getMembers(data), [data]);
  const currentMember = getCurrentMember(data) ?? members[0];
  const org = getOrg(data);
  const defaultChannelId =
    channels.find((channel) => channel.joined)?.id ?? channels[0]?.id ?? seedIds.design;
  const defaultWorkspaceRoute = useMemo<Route>(
    () => ({ name: 'channel', channelId: defaultChannelId }),
    [defaultChannelId],
  );
  const [route, navigate] = useHashRoute({ name: 'welcome' });

  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const [inviteManualOpen, setInviteManualOpen] = useState(false);
  const [profileMember, setProfileMember] = useState<MemberView | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const routeChannel = route.name === 'channel' ? getChannel(data, route.channelId) : undefined;
  const routeChannelId = route.name === 'channel' ? route.channelId : undefined;

  useEffect(() => {
    if (route.name === 'channel' && !routeChannel && channels.length > 0) {
      navigate({ name: 'channel', channelId: channels[0]!.id });
    }
  }, [channels, navigate, route.name, routeChannel]);

  const channelMessages = useMemo(
    () => (routeChannelId ? getChannelMessages(data, routeChannelId) : []),
    [data, routeChannelId],
  );

  let activeThreadId: ThreadId | undefined;
  if (route.name === 'channel' && routeChannel && route.threadId) {
    const thread = getThread(data, route.threadId);
    if (thread && thread.channelId === routeChannel.id) activeThreadId = route.threadId;
  }
  const focusId = route.name === 'channel' && activeThreadId ? route.focusId : undefined;
  const unreadActivity = getUnreadNotificationCount(data);
  const showInvite = inviteManualOpen || (route.name === 'home' && route.invite === true);

  function go(next: Route): void {
    setSidebarOpen(false);
    navigate(next);
  }

  function openChannel(channel: ChannelView): void {
    go({ name: 'channel', channelId: channel.id });
  }

  function openChannelById(channelId: ThreadId): void {
    go({ name: 'channel', channelId });
  }

  function openThread(rootId: ThreadId): void {
    if (route.name !== 'channel') return;
    go({ name: 'channel', channelId: route.channelId, threadId: rootId });
  }

  function openThreadSummary(summary: ThreadSummary): void {
    const location = threadLocation(summary);
    go({ name: 'channel', channelId: location.channelId, threadId: location.rootId });
  }

  function openNotification(notification: NotificationView): void {
    if (!notification.channelId) {
      go({ name: 'activity' });
      return;
    }
    if (notification.threadRootId) {
      go({
        name: 'channel',
        channelId: notification.channelId,
        threadId: notification.threadRootId,
        focusId: notification.subjectId,
      });
    } else {
      go({ name: 'channel', channelId: notification.channelId });
    }
  }

  function closeInvite(): void {
    setInviteManualOpen(false);
    if (route.name === 'home' && route.invite) navigate({ name: 'home' });
  }

  function openProfileById(memberId: ThreadId): void {
    const member = members.find((candidate) => candidate.id === memberId);
    if (member) setProfileMember(member);
  }

  function toggleTheme(): void {
    setTheme((current) => (current === 'dark' ? 'light' : 'dark'));
  }

  if (route.name === 'signup') {
    return (
      <>
        <SignupPage onDone={() => navigate({ name: 'welcome' })} />
        <Toasts />
      </>
    );
  }

  if (route.name === 'welcome') {
    return (
      <>
        <LandingPage
          onEnterDemo={() => navigate(defaultWorkspaceRoute)}
          onLoginLive={() => setConnectionOpen(true)}
        />
        {connectionOpen ? (
          <ConnectionModal
            onClose={() => setConnectionOpen(false)}
            onConnected={() => go({ name: 'home' })}
            onDisconnected={() => navigate({ name: 'welcome' })}
          />
        ) : null}
        <Toasts />
      </>
    );
  }

  if (!currentMember) {
    return (
      <div className="fatal-empty">
        <img src="/brawn-mark.svg" alt="" width={48} height={48} />
        <h1>This workspace has no members yet</h1>
        <p>The local Brawn snapshot is incomplete. Resetting the demo restores the seeded workspace.</p>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            void Promise.resolve(store.resetDemo?.()).catch(() => undefined);
          }}
        >
          Reset workspace
        </button>
      </div>
    );
  }

  const mobileTitle =
    route.name === 'channel'
      ? `#${routeChannel?.name ?? 'channel'}`
      : route.name === 'home'
        ? 'Home'
        : route.name === 'activity'
          ? 'Activity'
          : route.name === 'threads'
            ? 'Threads'
            : route.name === 'settings'
              ? 'Settings'
              : 'Later';

  const activeChannelId = route.name === 'channel' ? route.channelId : undefined;

  return (
    <div className="app-shell">
      <WorkspaceRail
        route={route}
        unreadActivity={unreadActivity}
        currentMember={currentMember}
        theme={theme}
        live={mode === 'live'}
        onNavigate={go}
        onCreateChannel={() => setCreateOpen(true)}
        onOpenProfile={setProfileMember}
        onOpenConnection={() => setConnectionOpen(true)}
        onToggleTheme={toggleTheme}
      />

      <ChannelSidebar
        orgName={org.name}
        subtitle={mode === 'live' ? 'Live on Comunitis' : 'Local preview workspace'}
        channels={channels}
        currentMember={currentMember}
        activeChannelId={activeChannelId}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onSelectChannel={openChannel}
        onCreateChannel={() => setCreateOpen(true)}
        onHome={() => go({ name: 'home' })}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenProfile={setProfileMember}
      />

      {sidebarOpen ? (
        <button
          type="button"
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-label="Close navigation"
        />
      ) : null}

      <div className="main-column">
        <MobileTopbar
          title={mobileTitle}
          onOpenMenu={() => setSidebarOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        <main className="main-content">
          {route.name === 'home' ? (
            <HomePanel
              data={data}
              currentMember={currentMember}
              onOpenChannel={openChannel}
              onOpenThread={openThreadSummary}
              onOpenNotification={openNotification}
              onCreateChannel={() => setCreateOpen(true)}
              onInvite={() => setInviteManualOpen(true)}
              onOpenSearch={() => setSearchOpen(true)}
              onOpenProfile={setProfileMember}
              onOpenActivity={() => go({ name: 'activity' })}
              onOpenThreads={() => go({ name: 'threads' })}
              mode={mode}
              liveComunitiID={live?.comunitiID}
              onOpenConnection={() => setConnectionOpen(true)}
            />
          ) : null}

          {route.name === 'activity' ? (
            <ActivityPanel
              data={data}
              currentMember={currentMember}
              onOpenNotification={openNotification}
              onOpenSearch={() => setSearchOpen(true)}
            />
          ) : null}

          {route.name === 'threads' ? (
            <ThreadsPanel
              data={data}
              currentMember={currentMember}
              onOpenThread={openThreadSummary}
              onOpenSearch={() => setSearchOpen(true)}
            />
          ) : null}

          {route.name === 'later' ? <LaterPanel /> : null}

          {route.name === 'settings' ? (
            <SettingsPage
              tab={route.tab ?? 'permissions'}
              onTabChange={(tab: SettingsTab) => go({ name: 'settings', tab })}
            />
          ) : null}

          {route.name === 'channel' && routeChannel ? (
            <div className={`conversation-layout ${activeThreadId ? 'has-thread' : ''}`}>
              <ChannelPanel
                channel={routeChannel}
                messages={channelMessages}
                members={members}
                currentMember={currentMember}
                onOpenThread={openThread}
                onOpenChannelDetails={() => setDetailsOpen(true)}
                onOpenSearch={() => setSearchOpen(true)}
                onOpenProfile={setProfileMember}
              />
              {activeThreadId ? (
                <ThreadPane
                  key={`${routeChannel.id}:${activeThreadId}`}
                  channelId={routeChannel.id}
                  rootId={activeThreadId}
                  focusId={focusId}
                  currentMember={currentMember}
                  members={members}
                  onClose={() => go({ name: 'channel', channelId: routeChannel.id })}
                  onOpenProfile={setProfileMember}
                />
              ) : null}
            </div>
          ) : null}

          {route.name === 'channel' && !routeChannel ? (
            <div className="empty-state empty-state--tall">
              <h2>Opening channel…</h2>
              <p>If this workspace is empty, create the first channel from the sidebar.</p>
            </div>
          ) : null}
        </main>
      </div>

      <MobileBottomNav route={route} unreadActivity={unreadActivity} onNavigate={go} />

      {searchOpen ? (
        <SearchPalette
          data={data}
          onClose={() => setSearchOpen(false)}
          onSelectChannel={(channelId) => openChannelById(channelId)}
          onSelectMember={openProfileById}
          onSelectMessage={({ channelId, rootId, focusId: messageFocus }) =>
            go({
              name: 'channel',
              channelId,
              threadId: rootId,
              ...(messageFocus ? { focusId: messageFocus } : {}),
            })
          }
        />
      ) : null}

      {createOpen ? (
        <CreateChannelModal
          onClose={() => setCreateOpen(false)}
          onCreated={(channelId) => {
            setCreateOpen(false);
            go({ name: 'channel', channelId });
          }}
        />
      ) : null}

      {showInvite ? <InviteModal data={data} onClose={closeInvite} /> : null}

      {connectionOpen ? (
        <ConnectionModal
          onClose={() => setConnectionOpen(false)}
          onConnected={() => go({ name: 'home' })}
          onDisconnected={() => go({ name: 'welcome' })}
        />
      ) : null}

      {profileMember ? (
        <ProfileModal member={profileMember} data={data} onClose={() => setProfileMember(null)} />
      ) : null}

      {detailsOpen && routeChannel ? (
        <ChannelDetailsModal
          data={data}
          channel={routeChannel}
          members={members}
          onClose={() => setDetailsOpen(false)}
        />
      ) : null}

      <Toasts />
    </div>
  );
}

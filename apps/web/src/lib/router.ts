import { useCallback, useEffect, useState } from 'react';
import { asThreadId, type ThreadId } from '@brawn/core';

export type Route =
  | { name: 'welcome' }
  | { name: 'home'; invite?: boolean }
  | { name: 'activity' }
  | { name: 'threads' }
  | { name: 'later' }
  | { name: 'settings'; tab?: 'permissions' | 'encryption' | 'access' }
  | { name: 'signup'; magicToken?: string }
  | { name: 'channel'; channelId: ThreadId; threadId?: ThreadId; focusId?: ThreadId };

export function routeToHash(route: Route): string {
  switch (route.name) {
    case 'welcome':
      return '#/welcome';
    case 'home':
      return route.invite ? '#/invite' : '#/home';
    case 'activity':
      return '#/activity';
    case 'threads':
      return '#/threads';
    case 'later':
      return '#/later';
    case 'settings':
      return route.tab ? `#/settings/${route.tab}` : '#/settings';
    case 'signup':
      return route.magicToken ? `#/signup?magic=${encodeURIComponent(route.magicToken)}` : '#/signup';
    case 'channel': {
      let hash = `#/channel/${encodeURIComponent(route.channelId)}`;
      if (route.threadId) {
        hash += `?thread=${encodeURIComponent(route.threadId)}`;
        if (route.focusId) hash += `&focus=${encodeURIComponent(route.focusId)}`;
      }
      return hash;
    }
  }
}

export function parseHash(hash: string): Route | null {
  const raw = hash.replace(/^#\/?/, '');
  if (!raw) return hash ? { name: 'welcome' } : null;
  // Key-manager magic links use a raw fragment (`#magic=...&c=...&k=...&n=...`)
  // so the bearer token never reaches a web server query log.
  if (raw.startsWith('magic=') || raw.startsWith('token=')) {
    return { name: 'signup' };
  }
  // Email invitations append ?invite= to the URL and carry the network locator
  // in the fragment (c=comuniti, k=manager key, n=encoded network).
  if (raw.includes('c=') && raw.includes('k=') && raw.includes('n=')) {
    return { name: 'signup' };
  }
  const [pathPart, queryPart = ''] = raw.split('?');
  const segments = (pathPart ?? '').split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(queryPart);
  switch (segments[0]) {
    case 'welcome':
      return { name: 'welcome' };
    case 'home':
      return { name: 'home' };
    case 'invite':
      return { name: 'home', invite: true };
    case 'activity':
      return { name: 'activity' };
    case 'threads':
      return { name: 'threads' };
    case 'later':
      return { name: 'later' };
    case 'settings': {
      const tab = segments[1];
      return tab === 'permissions' || tab === 'encryption' || tab === 'access'
        ? { name: 'settings', tab }
        : { name: 'settings' };
    }
    case 'signup':
      return { name: 'signup', ...(params.get('magic') ? { magicToken: params.get('magic')! } : {}) };
    case 'channel': {
      const channelId = segments[1];
      if (!channelId) return null;
      const thread = params.get('thread');
      const focus = params.get('focus');
      return {
        name: 'channel',
        channelId: asThreadId(channelId),
        ...(thread ? { threadId: asThreadId(thread) } : {}),
        ...(focus ? { focusId: asThreadId(focus) } : {}),
      };
    }
    default:
      return null;
  }
}

/** Lightweight history-based router. Every view and thread is addressable by hash. */
export function useHashRoute(defaultRoute: Route): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(() => {
    if (typeof window === 'undefined') return defaultRoute;
    return parseHash(window.location.hash) ?? defaultRoute;
  });

  useEffect(() => {
    const sync = () => {
      const parsed = parseHash(window.location.hash);
      if (parsed) setRoute(parsed);
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const navigate = useCallback((next: Route) => {
    const hash = routeToHash(next);
    setRoute(next);
    if (typeof window !== 'undefined' && window.location.hash !== hash) {
      window.history.pushState(null, '', hash);
      window.dispatchEvent(new Event('hashchange'));
    }
  }, []);

  return [route, navigate];
}

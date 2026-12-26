import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { DemoBrawnStore, type BrawnSnapshot, type BrawnStore } from '@brawn/core';
import {
  connectLiveWorkspace,
  createLiveWorkspace,
  disconnectLiveConnection,
  type ConnectLiveInput,
  type CreateLiveWorkspaceInput,
  type LiveConnection,
} from '@brawn/live';

const STORAGE_KEY = 'brawn.workspace.v1';
const CHANNEL_NAME = 'brawn.workspace.v1';

function loadSavedSnapshot(): BrawnSnapshot | undefined {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<BrawnSnapshot>;
    if (
      parsed.version !== 1 ||
      typeof parsed.orgId !== 'string' ||
      typeof parsed.currentMemberId !== 'string' ||
      typeof parsed.threads !== 'object' ||
      parsed.threads === null ||
      !Array.isArray(parsed.links)
    ) {
      return undefined;
    }
    return parsed as BrawnSnapshot;
  } catch {
    return undefined;
  }
}

function saveSnapshot(snapshot: BrawnSnapshot): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Storage may be full or blocked. The in-memory session still works.
  }
}

export interface BrawnWorkspaceContext {
  store: BrawnStore;
  demoStore: DemoBrawnStore;
  mode: 'demo' | 'live';
  live: LiveConnection | null;
  connecting: boolean;
  connectExisting: (input: ConnectLiveInput) => Promise<LiveConnection>;
  createWorkspace: (input: CreateLiveWorkspaceInput) => Promise<LiveConnection>;
  disconnect: () => Promise<void>;
}

const WorkspaceContext = createContext<BrawnWorkspaceContext | null>(null);

export function BrawnProvider({
  children,
  store: injectedStore,
}: {
  children: ReactNode;
  /** Tests and embedded clients can supply their own demo store. */
  store?: DemoBrawnStore;
}) {
  const channelRef = useRef<BroadcastChannel | null>(null);
  const instanceIdRef = useRef(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `tab-${Math.random().toString(36).slice(2)}`,
  );
  const [demoStore] = useState<DemoBrawnStore>(() => {
    if (injectedStore) return injectedStore;
    return new DemoBrawnStore({
      initialSnapshot: loadSavedSnapshot(),
      persist: saveSnapshot,
      broadcast: (snapshot) => {
        channelRef.current?.postMessage({
          type: 'snapshot',
          sender: instanceIdRef.current,
          snapshot,
        });
      },
    });
  });

  const [live, setLive] = useState<LiveConnection | null>(null);
  const liveRef = useRef<LiveConnection | null>(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    if (injectedStore || typeof BroadcastChannel === 'undefined') return undefined;
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;
    channel.onmessage = (event: MessageEvent) => {
      const message = event.data as { type?: string; sender?: string; snapshot?: BrawnSnapshot };
      if (message.type !== 'snapshot' || message.sender === instanceIdRef.current || !message.snapshot) {
        return;
      }
      try {
        demoStore.applyExternalSnapshot(message.snapshot);
      } catch {
        // Ignore snapshots from an incompatible future client.
      }
    };
    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, [demoStore, injectedStore]);

  useEffect(
    () => () => {
      const current = liveRef.current;
      liveRef.current = null;
      if (current) void disconnectLiveConnection(current).catch(() => undefined);
    },
    [],
  );

  const installLive = useCallback(async (connection: LiveConnection) => {
    const previous = liveRef.current;
    liveRef.current = connection;
    setLive(connection);
    if (previous) await disconnectLiveConnection(previous).catch(() => undefined);
    return connection;
  }, []);

  const connectExisting = useCallback(
    async (input: ConnectLiveInput) => {
      setConnecting(true);
      try {
        const connection = await connectLiveWorkspace(input);
        return await installLive(connection);
      } finally {
        setConnecting(false);
      }
    },
    [installLive],
  );

  const createWorkspace = useCallback(
    async (input: CreateLiveWorkspaceInput) => {
      setConnecting(true);
      try {
        const connection = await createLiveWorkspace(input);
        return await installLive(connection);
      } finally {
        setConnecting(false);
      }
    },
    [installLive],
  );

  const disconnect = useCallback(async () => {
    const current = liveRef.current;
    if (!current) return;
    setConnecting(true);
    try {
      liveRef.current = null;
      await disconnectLiveConnection(current);
      setLive(null);
    } finally {
      setConnecting(false);
    }
  }, []);

  const value = useMemo<BrawnWorkspaceContext>(
    () => ({
      store: live?.store ?? demoStore,
      demoStore,
      mode: live ? 'live' : 'demo',
      live,
      connecting,
      connectExisting,
      createWorkspace,
      disconnect,
    }),
    [connectExisting, connecting, createWorkspace, demoStore, disconnect, live],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useBrawnWorkspace(): BrawnWorkspaceContext {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error('useBrawnWorkspace must be used inside BrawnProvider');
  return context;
}

export function useBrawnStore(): BrawnStore {
  return useBrawnWorkspace().store;
}

export function useBrawnSnapshot(): BrawnSnapshot {
  const store = useBrawnStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export type RealtimeSyncReason =
  | 'auth'
  | 'schedule'
  | 'users'
  | 'certificates'
  | 'directory'
  | 'guidelines'
  | 'notifications'
  | 'chat'
  | 'mutation'
  | 'all';

export interface RealtimeSyncEvent {
  reason: RealtimeSyncReason;
  ts: number;
  source: 'sse' | 'tab' | 'visibility' | 'online';
}

const BROADCAST_CHANNEL_NAME = 'btg_laos_realtime_sync';
const STORAGE_PING_KEY = 'btg_laos_realtime_ping';
const STATIC_STORE_KEY = 'btg_mahosot_static_store_v1';

// Unique per-tab id so a tab does not echo its own BroadcastChannel message
const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

interface TabSyncPayload {
  reason: RealtimeSyncReason;
  ts: number;
  tabId: string;
}

/**
 * Broadcasts a local real-time sync signal to all other open browser tabs
 * (and same-origin windows) using both BroadcastChannel and localStorage.
 */
export function emitLocalRealtimeSync(
  reason: RealtimeSyncReason = 'all',
): void {
  if (typeof window === 'undefined') return;
  const payload: TabSyncPayload = {
    reason,
    ts: Date.now(),
    tabId: TAB_ID,
  };

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability
  }

  try {
    window.localStorage.setItem(STORAGE_PING_KEY, JSON.stringify(payload));
  } catch {
    // Ignore private-mode storage quota errors
  }
}

export interface SubscribeRealtimeOptions {
  /** Whether to open an SSE EventSource to /api/events (disable in pure static-host mode). */
  enableSse?: boolean;
  /** Minimum ms between callback invocations to coalesce rapid bursts. Default 120ms. */
  debounceMs?: number;
}

/**
 * Subscribes to live updates from:
 * 1. Express backend Server-Sent Events (/api/events)
 * 2. Cross-tab BroadcastChannel + localStorage storage events
 * 3. Tab visibility return & browser online reconnect events
 */
export function subscribeRealtimeSync(
  onEvent: (event: RealtimeSyncEvent) => void,
  options?: SubscribeRealtimeOptions,
): () => void {
  if (typeof window === 'undefined') return () => {};

  const enableSse = options?.enableSse !== false;
  const debounceMs = options?.debounceMs ?? 120;

  let closed = false;
  let debounceTimer: number | null = null;
  let pendingEvent: RealtimeSyncEvent | null = null;

  const scheduleEmit = (event: RealtimeSyncEvent) => {
    if (closed) return;
    pendingEvent = event;
    if (debounceTimer !== null) return;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      if (closed || !pendingEvent) return;
      const next = pendingEvent;
      pendingEvent = null;
      onEvent(next);
    }, debounceMs);
  };

  // 1. BroadcastChannel cross-tab listener
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = (msg: MessageEvent<TabSyncPayload>) => {
        const data = msg.data;
        if (!data || data.tabId === TAB_ID) return;
        scheduleEmit({
          reason: data.reason || 'all',
          ts: data.ts || Date.now(),
          source: 'tab',
        });
      };
    }
  } catch {
    channel = null;
  }

  // 2. localStorage storage event (fires across other tabs in all browsers)
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_PING_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue) as Partial<TabSyncPayload>;
        if (parsed.tabId === TAB_ID) return;
        scheduleEmit({
          reason: (parsed.reason as RealtimeSyncReason) || 'all',
          ts: parsed.ts || Date.now(),
          source: 'tab',
        });
      } catch {
        scheduleEmit({ reason: 'all', ts: Date.now(), source: 'tab' });
      }
      return;
    }
    if (e.key === STATIC_STORE_KEY) {
      scheduleEmit({ reason: 'all', ts: Date.now(), source: 'tab' });
    }
  };
  window.addEventListener('storage', onStorage);

  // 3. Reconcile when user returns to this tab or regains network connectivity
  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      scheduleEmit({ reason: 'all', ts: Date.now(), source: 'visibility' });
    }
  };
  const onOnline = () => {
    scheduleEmit({ reason: 'all', ts: Date.now(), source: 'online' });
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('online', onOnline);

  // 4. Server-Sent Events (/api/events) when Express backend is available
  let eventSource: EventSource | null = null;
  let sseReconnectTimer: number | null = null;
  let sseFailures = 0;
  let hasConnectedOnce = false;

  const connectSse = () => {
    if (closed || !enableSse || typeof EventSource === 'undefined') return;
    try {
      const es = new EventSource('/api/events');
      eventSource = es;

      es.onopen = () => {
        const wasReconnect = hasConnectedOnce;
        hasConnectedOnce = true;
        sseFailures = 0;
        if (wasReconnect) {
          scheduleEmit({ reason: 'all', ts: Date.now(), source: 'sse' });
        }
      };

      es.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data) as {
            type?: string;
            reason?: RealtimeSyncReason;
            ts?: number;
          };
          if (parsed.type === 'store_updated') {
            scheduleEmit({
              reason: parsed.reason || 'mutation',
              ts: parsed.ts || Date.now(),
              source: 'sse',
            });
          }
        } catch {
          // Ignore non-JSON comments/heartbeats
        }
      };

      es.onerror = () => {
        if (closed) return;
        sseFailures += 1;
        // Close and back off cleanly; stop retrying if endpoint is clearly absent (static host)
        try {
          es.close();
        } catch {
          // Ignore
        }
        eventSource = null;
        if (!hasConnectedOnce && sseFailures >= 2) {
          return;
        }
        const delay = Math.min(15000, 1500 * Math.pow(2, Math.min(sseFailures - 1, 3)));
        sseReconnectTimer = window.setTimeout(() => {
          sseReconnectTimer = null;
          connectSse();
        }, delay);
      };
    } catch {
      // Ignore EventSource init failure
    }
  };

  if (enableSse) {
    connectSse();
  }

  return () => {
    closed = true;
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (sseReconnectTimer !== null) {
      window.clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
    }
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // Ignore
      }
      eventSource = null;
    }
    if (channel) {
      try {
        channel.close();
      } catch {
        // Ignore
      }
      channel = null;
    }
    window.removeEventListener('storage', onStorage);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('online', onOnline);
  };
}

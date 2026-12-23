import { useCallback, useSyncExternalStore } from 'react';

export const OVERFLOW_QUEUE_COLLAPSED_STORAGE_KEY =
  'btg_overflow_queue_collapsed';
export const OVERFLOW_QUEUE_COLLAPSED_EVENT =
  'btg:overflow-queue-collapsed-change';

type Listener = () => void;

const listeners = new Set<Listener>();
let initialized = false;
let cachedCollapsed = true;

export function readOverflowQueueCollapsed(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(
      OVERFLOW_QUEUE_COLLAPSED_STORAGE_KEY,
    );
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

function ensureInitialized(): void {
  if (initialized) return;
  initialized = true;
  cachedCollapsed = readOverflowQueueCollapsed();

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event: StorageEvent) => {
      if (
        event.key === OVERFLOW_QUEUE_COLLAPSED_STORAGE_KEY ||
        event.key === null
      ) {
        const next = readOverflowQueueCollapsed();
        if (next !== cachedCollapsed) {
          cachedCollapsed = next;
          listeners.forEach((fn) => fn());
        }
      }
    });

    window.addEventListener(OVERFLOW_QUEUE_COLLAPSED_EVENT, (event: Event) => {
      const detail = (event as CustomEvent<{ collapsed?: boolean }>).detail;
      const next =
        typeof detail?.collapsed === 'boolean'
          ? detail.collapsed
          : readOverflowQueueCollapsed();
      if (next !== cachedCollapsed) {
        cachedCollapsed = next;
        listeners.forEach((fn) => fn());
      }
    });
  }
}

export function setOverflowQueueCollapsed(collapsed: boolean): void {
  ensureInitialized();
  cachedCollapsed = collapsed;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        OVERFLOW_QUEUE_COLLAPSED_STORAGE_KEY,
        String(collapsed),
      );
    } catch {
      // Ignore storage errors in restricted browsing modes
    }
    window.dispatchEvent(
      new CustomEvent(OVERFLOW_QUEUE_COLLAPSED_EVENT, {
        detail: { collapsed },
      }),
    );
  }
  listeners.forEach((fn) => fn());
}

export function toggleOverflowQueueCollapsed(): void {
  ensureInitialized();
  setOverflowQueueCollapsed(!cachedCollapsed);
}

function subscribe(listener: Listener): () => void {
  ensureInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): boolean {
  ensureInitialized();
  return cachedCollapsed;
}

function getServerSnapshot(): boolean {
  return true;
}

export function useOverflowQueueCollapse() {
  const isCollapsed = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const setCollapsed = useCallback((collapsed: boolean) => {
    setOverflowQueueCollapsed(collapsed);
  }, []);

  const setExpanded = useCallback((expanded: boolean) => {
    setOverflowQueueCollapsed(!expanded);
  }, []);

  const toggle = useCallback(() => {
    toggleOverflowQueueCollapsed();
  }, []);

  return {
    isCollapsed,
    isExpanded: !isCollapsed,
    setCollapsed,
    setExpanded,
    toggle,
  };
}

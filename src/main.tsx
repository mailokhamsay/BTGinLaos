import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FCFCFA] p-6 text-[#111111]">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-sm text-center space-y-3">
            <h1 className="text-lg font-bold">
              Bridge the Gap (BtG) Laos — Mahosot Hospital
            </h1>
            <p className="text-sm text-slate-600">
              Something went wrong while loading the page. Please refresh to try again.
            </p>
            <p className="text-xs text-rose-700 font-mono break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[40px] rounded-lg bg-[#FB5A0A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#E04D05]"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Prevent unrelated browser-extension injection errors (e.g. MetaMask inpage.js in iframe)
// and disabled Vite HMR WebSocket noise from bubbling into the application error overlay.
const isExtensionError = (source?: string, stack?: string, message?: string): boolean => {
  const haystack = `${source || ''} ${stack || ''} ${message || ''}`;
  return (
    haystack.includes('chrome-extension://') ||
    haystack.includes('moz-extension://') ||
    haystack.includes('safari-extension://') ||
    haystack.includes('ejbalbakoplchlghecdalmeeeajnimhm') ||
    haystack.includes('Failed to connect to MetaMask') ||
    haystack.includes('Error restoring session') ||
    haystack.includes('WebSocket closed without opened') ||
    haystack.includes('[vite] failed to connect to websocket')
  );
};

const extractReasonText = (reason: unknown, depth = 0): string => {
  if (reason == null || depth > 2) return '';
  if (typeof reason === 'string') return reason;
  if (reason instanceof Error) {
    const causeText =
      'cause' in reason ? extractReasonText((reason as { cause?: unknown }).cause, depth + 1) : '';
    return `${reason.message} ${reason.stack || ''} ${causeText}`;
  }
  if (typeof reason === 'object') {
    const obj = reason as Record<string, unknown>;
    return `${typeof obj.message === 'string' ? obj.message : ''} ${typeof obj.stack === 'string' ? obj.stack : ''} ${extractReasonText(obj.error, depth + 1)} ${extractReasonText(obj.cause, depth + 1)}`;
  }
  return String(reason);
};

window.addEventListener(
  'error',
  (event) => {
    const stack = event.error instanceof Error ? event.error.stack : undefined;
    if (isExtensionError(event.filename, stack, event.message)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

window.addEventListener(
  'unhandledrejection',
  (event) => {
    const reason = event.reason;
    const stack = reason instanceof Error ? reason.stack : undefined;
    const message = extractReasonText(reason);
    if (isExtensionError(undefined, stack, message)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

(window as Window & { __BTG_APP_MOUNTED__?: boolean }).__BTG_APP_MOUNTED__ = true;

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>,
);

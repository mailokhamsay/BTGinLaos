import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Prevent unrelated browser-extension injection errors (e.g. MetaMask inpage.js in iframe)
// from bubbling into the application error overlay while preserving all app errors.
const isExtensionError = (source?: string, stack?: string, message?: string): boolean => {
  const haystack = `${source || ''} ${stack || ''}`;
  if (
    haystack.includes('chrome-extension://') ||
    haystack.includes('moz-extension://') ||
    haystack.includes('safari-extension://')
  ) {
    return true;
  }
  return typeof message === 'string' && message.includes('Failed to connect to MetaMask');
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
    const message =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : undefined;
    if (isExtensionError(undefined, stack, message)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

createRoot(document.getElementById('root')!).render(<App />);

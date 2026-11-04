import React from 'react';
import ReactDOM from 'react-dom/client';
import { lazy, Suspense, useEffect, useState } from 'react';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './styles/index.css';
import './styles/scene3d.css';

// A phone gets its own layout (src/mobile), a parallel UI over the same live data; the desktop dashboard is unchanged.
// ?view=mobile or ?view=desktop (or the buttons in the app) pick one and remember it.
const MobileApp = lazy(() => import('./mobile/MobileApp.tsx'));
const NARROW = '(max-width: 820px)';
function preferredView(): 'mobile' | 'desktop' {
  try {
    const q = new URLSearchParams(window.location.search).get('view');
    if (q === 'mobile' || q === 'desktop') localStorage.setItem('mm.view', q);
    const saved = localStorage.getItem('mm.view');
    if (saved === 'mobile' || saved === 'desktop') return saved;
  } catch { /* storage unavailable */ }
  return window.matchMedia(NARROW).matches ? 'mobile' : 'desktop';
}
function Root() {
  const [view, setView] = useState(preferredView);
  useEffect(() => {
    // Without a saved choice, follow the window: rotating a tablet or resizing a browser switches layouts.
    const mq = window.matchMedia(NARROW);
    const on = () => { try { if (localStorage.getItem('mm.view')) return; } catch { /* ignore */ } setView(mq.matches ? 'mobile' : 'desktop'); };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return view === 'mobile' ? <Suspense fallback={null}><MobileApp /></Suspense> : <App />;
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>
);

// Installable app: a service worker needs HTTPS (or localhost); on plain http the page still works and can be added to the home screen.
if ('serviceWorker' in navigator && window.isSecureContext && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* not installable here */ }); });
}

// Chrome fires this once the app is installable (https + manifest + service worker). Keep it so the app can offer its own Install button.
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); (window as unknown as { __installPrompt?: Event }).__installPrompt = e; window.dispatchEvent(new Event('mm-installable')); });

import { useEffect, useState } from 'react';

type InstallEvent = Event & { prompt: () => Promise<void> };
type Win = Window & { __installPrompt?: InstallEvent };

/** How to install the dashboard as an app on this device: the real button when the browser allows it, otherwise the steps for this device. */
export function InstallApp() {
  const [ready, setReady] = useState<boolean>(() => !!(window as Win).__installPrompt);
  useEffect(() => { const on = () => setReady(true); window.addEventListener('mm-installable', on); return () => window.removeEventListener('mm-installable', on); }, []);
  const [httpsHost, setHttpsHost] = useState<string | null>(null);
  useEffect(() => { fetch('/version').then((r) => r.json()).then((j) => setHttpsHost(j?.httpsHost ?? null)).catch(() => {}); }, []);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (standalone) return <p style={{ margin: 0 }}>This is already running as an installed app.</p>;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const install = async () => { const ev = (window as Win).__installPrompt; if (ev) { await ev.prompt(); (window as Win).__installPrompt = undefined; setReady(false); } };
  if (ready) return <button className="mm-btn" onClick={() => void install()}>Install Mapper on this device</button>;
  if (ios) return <p style={{ margin: 0 }}>In Safari, tap the <b>Share</b> button, then <b>Add to Home Screen</b>.</p>;
  if (window.isSecureContext) return <p style={{ margin: 0 }}>Open the browser menu (⋮) and choose <b>Install app</b> or <b>Add to Home screen</b>. If it is not listed yet, reload once and wait a few seconds.</p>;
  if (httpsHost) return <><p style={{ margin: '0 0 10px' }}>Installing needs the secure address. Open it, sign in, and the install option appears.</p><a className="mm-btn" href={`https://${httpsHost}/`} style={{ display: 'inline-block', textDecoration: 'none' }}>Open https://{httpsHost}</a></>;
  return <p style={{ margin: 0 }}>Android and desktop Chrome offer the install only on a secure (https) address. An admin runs <code>bash deploy/enable-https.sh</code> on the server once, then open the https address. On iPhone, Share → Add to Home Screen already works.</p>;
}

const DISMISS_KEY = 'mm.install.dismissed';

/** A slim banner offered once on a phone: install now when the browser allows it, or the way to get there. Hidden once installed or dismissed. */
export function InstallBanner() {
  const [ready, setReady] = useState<boolean>(() => !!(window as Win).__installPrompt);
  const [httpsHost, setHttpsHost] = useState<string | null>(null);
  const [showSteps, setShowSteps] = useState(false);
  const [gone, setGone] = useState<boolean>(() => { try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  useEffect(() => { const on = () => setReady(true); window.addEventListener('mm-installable', on); return () => window.removeEventListener('mm-installable', on); }, []);
  useEffect(() => { fetch('/version').then((r) => r.json()).then((j) => setHttpsHost(j?.httpsHost ?? null)).catch(() => {}); }, []);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const secure = window.isSecureContext;
  const dismiss = () => { setGone(true); try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ } };
  if (standalone || gone) return null;
  // Nothing useful to offer yet (a secure page whose browser has not said the app is installable): stay out of the way.
  if (!ready && !ios && (secure || !httpsHost)) return null;
  const install = async () => { const ev = (window as Win).__installPrompt; if (ev) { await ev.prompt(); (window as Win).__installPrompt = undefined; setReady(false); dismiss(); } };
  return (
    <div className="mob-install" role="region" aria-label="Install the app">
      <div className="mob-install-text"><b>Install Mapper</b><small>{ready ? 'Add it to your home screen and open it like an app.' : ios ? 'Add it to your home screen.' : 'Installing needs the secure address.'}</small></div>
      {ready && <button className="mob-install-btn" onClick={() => void install()}>Install</button>}
      {!ready && ios && <button className="mob-install-btn" onClick={() => setShowSteps((v) => !v)}>How</button>}
      {!ready && !ios && !secure && httpsHost && <a className="mob-install-btn" href={`https://${httpsHost}/`}>Open</a>}
      <button className="mob-install-x" onClick={dismiss} aria-label="Dismiss">×</button>
      {showSteps && <p className="mob-install-steps">In Safari tap <b>Share</b>, then <b>Add to Home Screen</b>.</p>}
    </div>
  );
}

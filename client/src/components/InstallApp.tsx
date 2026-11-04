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

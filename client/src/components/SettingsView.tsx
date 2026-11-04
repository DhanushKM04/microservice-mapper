import { useCallback, useEffect, useState } from 'react';
import { PageShell, PageHeader, Panel } from './ui/Panel';
import { InstallApp } from './InstallApp';

interface TempKey { id: string; name: string; expires: string }
const row = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 34, fontSize: 13 } as const;
const label = { color: 'var(--color-text-muted)' } as const;

/** Everything that is about the deployment and the person, not about the systems being watched. */
export function SettingsView() {
  const [who, setWho] = useState<string | null>(null);
  const [version, setVersion] = useState<{ version: string; number: string | null; deployedAt: string | null } | null>(null);
  const [history, setHistory] = useState<{ number: string; commit: string; deployedAt: string }[]>([]);
  const [keys, setKeys] = useState<TempKey[]>([]);
  const view = (() => { try { return localStorage.getItem('mm.view') ?? 'auto'; } catch { return 'auto'; } })();

  const loadKeys = useCallback(() => { fetch('/api/config/remote/key').then((r) => (r.ok ? r.json() : [])).then(setKeys).catch(() => setKeys([])); }, []);
  useEffect(() => {
    fetch('/auth/me').then((r) => (r.ok ? r.json() : null)).then((j) => setWho(j?.enabled && j.user ? String(j.user) : null)).catch(() => {});
    fetch('/version').then((r) => r.json()).then(setVersion).catch(() => {});
    fetch('/api/version/history').then((r) => (r.ok ? r.json() : [])).then(setHistory).catch(() => setHistory([]));
    loadKeys();
  }, [loadKeys]);

  const signOut = async () => { try { await fetch('/auth/logout', { method: 'POST' }); } finally { window.location.replace('/login'); } };
  const removeKey = async (id: string) => { await fetch(`/api/config/remote/key/${id}`, { method: 'DELETE' }); loadKeys(); };
  const setLayout = (v: 'mobile' | 'desktop' | 'auto') => { try { if (v === 'auto') localStorage.removeItem('mm.view'); else localStorage.setItem('mm.view', v); } catch { /* ignore */ } window.location.reload(); };

  return (
    <PageShell>
      <PageHeader title="Settings">Account, this server, the app install and temporary keys. Nothing here changes how a system is monitored.</PageHeader>

      <Panel title="Account" subtitle={who ? `Signed in as ${who}` : 'Sign-in is not enabled on this server'}
        actions={who ? <button className="mm-btn" onClick={signOut}>Sign out</button> : undefined}>
        <div style={row}><span style={label}>Session</span><span>Kept for 12 hours, or 30 days if you ticked "Keep me signed in"</span></div>
      </Panel>

      <Panel title="This server" subtitle="What is running here">
        <div style={row}><span style={label}>Running version</span><span title={version?.version && version.version !== 'unknown' ? `commit ${version.version}` : undefined} style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{version?.number ? `v${version.number}` : 'unknown'}</span></div>
        <div style={row}><span style={label}>Deployed</span><span>{version?.deployedAt ? new Date(version.deployedAt).toLocaleString() : '–'}</span></div>
        {history.length > 1 && (
          <div style={{ margin: '4px 0 6px' }}>
            <div style={{ ...label, fontSize: 12, marginBottom: 4 }}>Earlier versions on this server</div>
            {history.slice(1, 6).map((h) => <div key={h.number + h.commit} style={{ ...row, minHeight: 26, fontSize: 12.5 }}><span>v{h.number}</span><span style={label}>{new Date(h.deployedAt).toLocaleString()}</span></div>)}
          </div>
        )}
        <div style={row}><span style={label}>Updates</span><span>Automatic: the server checks GitHub at boot and every 10 minutes</span></div>
      </Panel>

      <Panel title="Install as an app" subtitle="Home-screen icon, opens full screen">
        <InstallApp />
      </Panel>

      <Panel title="Layout" subtitle={`Now: ${view === 'auto' ? 'automatic (phone layout on small screens)' : `${view} layout`}`}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="mm-btn" onClick={() => setLayout('mobile')}>Phone layout</button>
          <button className="mm-btn" onClick={() => setLayout('desktop')}>Desktop layout</button>
          <button className="mm-btn" onClick={() => setLayout('auto')}>Automatic</button>
        </div>
      </Panel>

      <Panel title="Temporary keys" subtitle="Uploaded .pem files kept on this server">
        {keys.length === 0 ? <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: 13 }}>None. A key you upload in Add project appears here and is deleted automatically.</p>
          : keys.map((k) => (
            <div key={k.id} style={row}>
              <span>{k.name} <span style={label}>· deleted {new Date(k.expires).toLocaleString()}</span></span>
              <button className="mm-btn" onClick={() => void removeKey(k.id)}>Delete now</button>
            </div>))}
      </Panel>
    </PageShell>
  );
}

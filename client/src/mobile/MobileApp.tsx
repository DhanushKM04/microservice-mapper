import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, Box, Gauge, MoreHorizontal, RefreshCw, Search, ShieldAlert, X } from 'lucide-react';
import { useGraphData } from '../hooks/useGraphData';
import { useEngineMode } from '../hooks/useEngineMode';
import { Scene3D } from '../components/3d/Scene3D';
import { EnginesView } from '../components/EnginesView';
import { RemoteConfigPanel } from '../components/RemoteConfigPanel';
import { TrafficControlPanel } from '../components/TrafficControlPanel';
import type { DependencyEdge, Incident, ServiceNode } from '../types';
import { InstallApp, InstallBanner } from '../components/InstallApp';
import './mobile.css';

/**
 * The phone version: a separate, parallel layout for small screens. It reads the same live data as the desktop dashboard but
 * shows it as cards and lists with a bottom tab bar, instead of the 2D/3D canvases. The desktop dashboard is untouched.
 */
type Tab = 'overview' | 'map' | 'incidents' | 'risk' | 'more';
type Insight = 'risk' | 'links' | 'metrics';
type Overlay = null | 'engines' | 'add' | 'traffic';
const COLOR: Record<string, string> = { healthy: '#3ecf8e', degraded: '#e8a33d', critical: '#ef5f67', unknown: '#6b7079' };
const pct = (v: number | null | undefined) => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '–');
const short = (id: string) => id.split(':').pop() ?? id;

function Chip({ status }: { status: string }) {
  return <span className="mob-chip" style={{ color: COLOR[status] ?? COLOR.unknown }}><i style={{ background: COLOR[status] ?? COLOR.unknown }} />{status}</span>;
}
function Bar({ value, color }: { value: number; color: string }) {
  return <div className="mob-bar"><span style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></div>;
}
const barColor = (v: number) => (v > 80 ? COLOR.critical : v > 60 ? COLOR.degraded : COLOR.healthy);

export default function MobileApp() {
  const { nodes, edges, status, isConnected, lastUpdate } = useGraphData();
  const [tab, setTab] = useState<Tab>('overview');
  const [project, setProject] = useState('ALL');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [insight, setInsight] = useState<Insight>('risk');
  const [who, setWho] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);

  const all = useMemo(() => nodes.map((n) => n.data as unknown as ServiceNode), [nodes]);
  const projects = useMemo(() => [...new Set(all.map((s) => s.project))].sort(), [all]);
  const services = useMemo(() => (project === 'ALL' ? all : all.filter((s) => s.project === project)), [all, project]);
  const byId = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const mapNodes = useMemo(() => (project === 'ALL' ? nodes : nodes.filter((n) => (n.data as unknown as ServiceNode).project === project)), [nodes, project]);
  const mapEdges = useMemo(() => { const ids = new Set(mapNodes.map((n) => n.id)); return edges.filter((e) => ids.has(e.source) && ids.has(e.target)); }, [edges, mapNodes]);
  const links = useMemo(() => edges.map((e) => e.data as unknown as DependencyEdge), [edges]);
  const shownLinks = useMemo(() => { const ids = new Set(services.map((x) => x.id)); return links.filter((l) => ids.has(l.source) && ids.has(l.target)); }, [links, services]);
  const counts = useMemo(() => {
    const c = { healthy: 0, degraded: 0, critical: 0, unknown: 0 };
    for (const s of services) c[s.status] = (c[s.status] ?? 0) + 1;
    return c;
  }, [services]);

  // Incidents are fetched per project, on the same cadence as the desktop page. A failed poll keeps what is on screen.
  const projectKey = projects.join('|');
  useEffect(() => {
    let off = false;
    const load = async () => {
      const ids = project === 'ALL' ? (projectKey ? projectKey.split('|') : []) : [project];
      const got = await Promise.all(ids.map((p) => fetch(`/api/incidents?targetId=${encodeURIComponent(p.toLowerCase())}`).then((r) => (r.ok ? (r.json() as Promise<unknown>) : null)).catch(() => null)));
      if (off || (ids.length > 0 && got.every((g) => g === null))) return;
      const seen = new Set<string>();
      const list = got.flat().filter((i): i is Incident => !!i && typeof i === 'object' && 'id' in i && !seen.has((i as Incident).id) && !!seen.add((i as Incident).id));
      setIncidents(list.sort((a, b) => Number(b.endedAt === null) - Number(a.endedAt === null) || b.detectedAt.localeCompare(a.detectedAt)));
    };
    void load();
    const t = setInterval(load, 5000);
    return () => { off = true; clearInterval(t); };
  }, [project, projectKey]);

  useEffect(() => {
    fetch('/auth/me').then((r) => (r.ok ? r.json() : null)).then((j) => setWho(j?.enabled && j.user ? String(j.user) : null)).catch(() => {});
    fetch('/version').then((r) => r.json()).then((j) => setVersion(j?.number ? `v${j.number}` : null)).catch(() => {});
  }, []);

  const risky = useMemo(() => [...services].filter((s) => typeof s.analytics?.failureProbability === 'number')
    .sort((a, b) => (b.analytics!.failureProbability ?? 0) - (a.analytics!.failureProbability ?? 0)), [services]);
  const shown = useMemo(() => services.filter((s) => !query || s.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => ['critical', 'degraded', 'unknown', 'healthy'].indexOf(a.status) - ['critical', 'degraded', 'unknown', 'healthy'].indexOf(b.status) || a.name.localeCompare(b.name)), [services, query]);
  const active = incidents.filter((i) => i.endedAt === null);
  const sel = selectedId ? byId.get(selectedId) ?? null : null;

  const signOut = async () => { try { await fetch('/auth/logout', { method: 'POST' }); } finally { window.location.replace('/login'); } };
  const desktop = () => { try { localStorage.setItem('mm.view', 'desktop'); } catch { /* ignore */ } window.location.reload(); };

  const ServiceRow = ({ s }: { s: ServiceNode }) => (
    <button className="mob-row" onClick={() => setSelectedId(s.id)}>
      <i className="mob-dot" style={{ background: COLOR[s.status] ?? COLOR.unknown }} />
      <span className="mob-row-main"><b>{s.name}</b><small>{s.project} · {s.type}</small></span>
      <span className="mob-row-side">{typeof s.analytics?.failureProbability === 'number' ? <em style={{ color: s.analytics.failureProbability >= 0.7 ? COLOR.critical : s.analytics.failureProbability >= 0.4 ? COLOR.degraded : 'inherit' }}>{pct(s.analytics.failureProbability)}</em> : null}<Chip status={s.status} /></span>
    </button>
  );

  return (
    <div className="mob">
      <header className="mob-top">
        <div className="mob-title"><b>Mapper</b><small>{tab === 'overview' ? 'Overview' : tab === 'map' ? 'Spatial view' : tab === 'incidents' ? 'Incidents' : tab === 'risk' ? 'Insights' : 'More'}</small></div>
        <select className="mob-select" value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
          <option value="ALL">All projects</option>
          {projects.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <button className="mob-icon" onClick={() => window.location.reload()} aria-label="Refresh"><RefreshCw size={18} /></button>
      </header>

      <InstallBanner />
      <main className={`mob-body${tab === 'map' ? ' flush' : ''}`}>
        {tab === 'overview' && (
          <>
            <div className="mob-live"><i style={{ background: isConnected ? COLOR.healthy : COLOR.critical }} />{isConnected ? 'Live' : 'Reconnecting…'}{lastUpdate ? <span> · {new Date(lastUpdate).toLocaleTimeString()}</span> : null}</div>
            <div className="mob-tiles">
              {(['healthy', 'degraded', 'critical'] as const).map((k) => (
                <div key={k} className="mob-tile" style={{ borderColor: counts[k] && k !== 'healthy' ? `${COLOR[k]}66` : undefined }}>
                  <b style={{ color: COLOR[k] }}>{counts[k]}</b><small>{k}</small>
                </div>
              ))}
            </div>
            {all.length === 0 && <div className="mob-card"><b>No systems yet</b><p>Add a project from the desktop view (More → Open desktop view), or upload a key there. It will appear here.</p></div>}
            {active.length > 0 && (<>
              <h3 className="mob-h">Active incidents</h3>
              {active.slice(0, 3).map((i) => <IncidentCard key={i.id} i={i} nameOf={(id) => byId.get(id)?.name ?? short(id)} />)}
            </>)}
            {active.length === 0 && all.length > 0 && <div className="mob-card ok"><b>All clear</b><p>No active incident{project === 'ALL' ? ' in any project' : ''}.</p></div>}
            {risky.length > 0 && (<>
              <h3 className="mob-h">Most at risk</h3>
              <div className="mob-list">{risky.slice(0, 4).map((s) => <ServiceRow key={s.id} s={s} />)}</div>
            </>)}
            <h3 className="mob-h">All services</h3>
            <label className="mob-search"><Search size={16} /><input placeholder="Find a service" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
            <div className="mob-list">{shown.map((s) => <ServiceRow key={s.id} s={s} />)}{shown.length === 0 && <div className="mob-card"><p>No service matches.</p></div>}</div>
          </>
        )}

        {tab === 'incidents' && (
          incidents.length === 0 ? <div className="mob-card ok"><b>No incidents</b><p>Nothing has been detected{project === 'ALL' ? '' : ' for this project'}.</p></div>
            : incidents.map((i) => <IncidentCard key={i.id} i={i} nameOf={(id) => byId.get(id)?.name ?? short(id)} full />)
        )}

        {tab === 'risk' && (
          <>
            <div className="mob-seg three">{(['risk', 'links', 'metrics'] as const).map((k) => <button key={k} className={insight === k ? 'on' : ''} onClick={() => setInsight(k)}>{k === 'risk' ? 'Cascade risk' : k === 'links' ? 'Links' : 'Metrics'}</button>)}</div>
            {insight === 'risk' && (
              risky.length === 0 ? <div className="mob-card"><b>No prediction yet</b><p>The cascade model needs a few readings.</p></div>
                : <div className="mob-list">{risky.map((s) => (
                  <button className="mob-row col" key={s.id} onClick={() => setSelectedId(s.id)}>
                    <span className="mob-row-main"><b>{s.name}</b><small>{s.analytics?.cascadeVia ? `mostly via ${short(String(s.analytics.cascadeVia))}` : 'from its own state'}</small></span>
                    <span className="mob-prob" style={{ color: (s.analytics!.failureProbability ?? 0) >= 0.7 ? COLOR.critical : (s.analytics!.failureProbability ?? 0) >= 0.4 ? COLOR.degraded : COLOR.healthy }}>{pct(s.analytics!.failureProbability)}</span>
                    <Bar value={(s.analytics!.failureProbability ?? 0) * 100} color={(s.analytics!.failureProbability ?? 0) >= 0.7 ? COLOR.critical : (s.analytics!.failureProbability ?? 0) >= 0.4 ? COLOR.degraded : COLOR.healthy} />
                  </button>))}</div>
            )}
            {insight === 'links' && (
              shownLinks.length === 0 ? <div className="mob-card"><b>No links yet</b><p>Calls between services appear once they are observed or declared.</p></div>
                : <div className="mob-list">{shownLinks.map((l) => {
                  const lat = l.metrics?.p95Latency ?? l.metrics?.latency; const err = l.metrics?.errorRate;
                  return (
                    <div className="mob-row col static" key={l.id}>
                      <span className="mob-row-main"><b>{byId.get(l.source)?.name ?? short(l.source)} → {byId.get(l.target)?.name ?? short(l.target)}</b>
                        <small>{l.type}{l.protocol ? ` · ${l.protocol}` : ''} · {l.observed && l.declared ? 'observed and declared' : l.observed ? 'observed' : 'declared'}{typeof lat === 'number' ? ` · ${Math.round(lat)} ms` : ''}{typeof err === 'number' ? ` · ${(err * 100).toFixed(1)}% errors` : ''}</small></span>
                      <Chip status={(l as { status?: string }).status === 'failed' ? 'critical' : (l as { status?: string }).status === 'degraded' ? 'degraded' : l.observed ? 'healthy' : 'unknown'} />
                    </div>);
                })}</div>
            )}
            {insight === 'metrics' && (
              <div className="mob-list">{shown.map((s) => (
                <button className="mob-row col" key={s.id} onClick={() => setSelectedId(s.id)}>
                  <span className="mob-row-main"><b>{s.name}</b><small>{s.project} · restarts {s.metadata?.restartCount ?? 0}{typeof s.metrics?.requestRate === 'number' ? ` · ${s.metrics.requestRate.toFixed(1)} req/s` : ''}{typeof s.metrics?.latencyP95 === 'number' ? ` · p95 ${Math.round(s.metrics.latencyP95)} ms` : ''}{typeof s.metrics?.errorRate === 'number' ? ` · ${(s.metrics.errorRate * 100).toFixed(1)}% errors` : ''}</small></span>
                  <span className="mob-two"><small>CPU {(s.metrics?.cpuOfAllowance ?? s.metrics?.cpu ?? 0).toFixed(0)}%</small><Bar value={s.metrics?.cpuOfAllowance ?? s.metrics?.cpu ?? 0} color={barColor(s.metrics?.cpuOfAllowance ?? s.metrics?.cpu ?? 0)} /></span>
                  <span className="mob-two"><small>Memory {(s.metrics?.memoryPercent ?? 0).toFixed(0)}%</small><Bar value={s.metrics?.memoryPercent ?? 0} color={barColor(s.metrics?.memoryPercent ?? 0)} /></span>
                </button>))}</div>
            )}
          </>
        )}

        {tab === 'map' && (
          <div className="mob-3d">
            {mapNodes.length === 0 ? <div className="mob-card" style={{ margin: 14 }}><b>Nothing to show yet</b><p>Add a project (More → Add a project) and the 3D view appears here. Drag to rotate, pinch to zoom, tap a service for details.</p></div>
              : <Scene3D nodes={mapNodes} edges={mapEdges} selectedNodeId={selectedId} onNodeClick={setSelectedId} onPaneClick={() => setSelectedId(null)} />}
          </div>
        )}

        {tab === 'more' && <More onOverlay={setOverlay} who={who} version={version} status={status?.status} onSignOut={signOut} onDesktop={desktop} />}
      </main>

      {sel && (
        <div className="mob-sheet-wrap" onClick={() => setSelectedId(null)}>
          <div className="mob-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="mob-sheet-head"><div><b>{sel.name}</b><small>{sel.project} · {sel.type}</small></div><button className="mob-icon" onClick={() => setSelectedId(null)} aria-label="Close"><X size={18} /></button></div>
            <Chip status={sel.status} />
            <div className="mob-grid">
              <div><small>CPU</small><b>{(sel.metrics?.cpuOfAllowance ?? sel.metrics?.cpu ?? 0).toFixed(1)}%</b><Bar value={sel.metrics?.cpuOfAllowance ?? sel.metrics?.cpu ?? 0} color={barColor(sel.metrics?.cpuOfAllowance ?? sel.metrics?.cpu ?? 0)} /></div>
              <div><small>Memory</small><b>{(sel.metrics?.memoryPercent ?? 0).toFixed(1)}%</b><Bar value={sel.metrics?.memoryPercent ?? 0} color={barColor(sel.metrics?.memoryPercent ?? 0)} /></div>
              <div><small>Predicted failure</small><b>{pct(sel.analytics?.failureProbability)}</b></div>
              <div><small>Health score</small><b>{typeof sel.analytics?.healthScore === 'number' ? Math.round(sel.analytics.healthScore) : '–'}</b></div>
            </div>
            <Rel title="Depends on" ids={links.filter((l) => l.source === sel.id).map((l) => l.target)} byId={byId} onPick={setSelectedId} />
            <Rel title="Used by" ids={links.filter((l) => l.target === sel.id).map((l) => l.source)} byId={byId} onPick={setSelectedId} />
          </div>
        </div>
      )}

      {overlay && (
        <div className="mob-overlay">
          <div className="mob-overlay-bar"><b>{overlay === 'engines' ? 'Detection engines' : overlay === 'add' ? 'Add a project' : 'Traffic generator'}</b><button className="mob-icon" onClick={() => setOverlay(null)} aria-label="Close"><X size={20} /></button></div>
          <div className="mob-overlay-body">
            {overlay === 'engines' && <EnginesView selectedProject={project} />}
            {overlay === 'add' && <RemoteConfigPanel onClose={() => setOverlay(null)} editTargetId={null} onDiscoveryStart={() => setOverlay(null)} />}
            {overlay === 'traffic' && <TrafficControlPanel onClose={() => setOverlay(null)} />}
          </div>
        </div>
      )}

      <nav className="mob-tabs" aria-label="Sections">
        {([['overview', Gauge, 'Overview'], ['map', Box, '3D'], ['incidents', AlertTriangle, 'Incidents'], ['risk', ShieldAlert, 'Insights'], ['more', MoreHorizontal, 'More']] as const).map(([k, Icon, label]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} aria-current={tab === k}>
            <Icon size={20} />{label}{k === 'incidents' && active.length > 0 ? <em>{active.length}</em> : null}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Tools({ onOverlay }: { onOverlay: (o: Overlay) => void }) {
  const { mode, change, busy } = useEngineMode();
  const pages: [string, string][] = [['Traces', 'TRACES'], ['Architecture', 'Architecture'], ['Experiments', 'EXPERIMENTS']];
  const open = (tab: string) => { try { localStorage.setItem('mm.view', 'desktop'); } catch { /* ignore */ } window.location.assign(`/?tab=${encodeURIComponent(tab)}`); };
  return (
    <>
      <h3 className="mob-h">Detection engine</h3>
      <div className="mob-card">
        <div className="mob-seg">{(['rules', 'hybrid', 'ml'] as const).map((m) => <button key={m} className={mode === m ? 'on' : ''} disabled={busy || mode === null} onClick={() => void change(m)}>{m === 'ml' ? 'ML' : m[0].toUpperCase() + m.slice(1)}</button>)}</div>
        <small>Which engine drives incidents and alarms. Compare them on the Engines page.</small>
        <button className="mob-btn ghost" onClick={() => onOverlay('engines')}>Detection engines page</button>
      </div>
      <h3 className="mob-h">Tools</h3>
      <div className="mob-card">
        <button className="mob-btn" onClick={() => onOverlay('add')}>Add a project (upload .pem)</button>
        <button className="mob-btn ghost" onClick={() => onOverlay('traffic')}>Traffic generator</button>
      </div>
      <h3 className="mob-h">Wide pages</h3>
      <div className="mob-card"><div className="mob-links">{pages.map(([label, tab]) => <a key={tab} href={`/?tab=${encodeURIComponent(tab)}`} onClick={(e) => { e.preventDefault(); open(tab); }}>{label}</a>)}</div><small>These are wide diagrams and tables. They open in the full dashboard layout and read best with the phone turned sideways; Settings → Layout brings the phone layout back.</small></div>
    </>
  );
}

function Rel({ title, ids, byId, onPick }: { title: string; ids: string[]; byId: Map<string, ServiceNode>; onPick: (id: string) => void }) {
  const uniq = [...new Set(ids)];
  if (!uniq.length) return null;
  return (<><h4 className="mob-h">{title}</h4><div className="mob-tags">{uniq.map((id) => <button key={id} onClick={() => onPick(id)}><i style={{ background: COLOR[byId.get(id)?.status ?? 'unknown'] }} />{byId.get(id)?.name ?? short(id)}</button>)}</div></>);
}

function IncidentCard({ i, nameOf, full }: { i: Incident; nameOf: (id: string) => string; full?: boolean }) {
  const [open, setOpen] = useState(!!full && i.endedAt === null);
  const cause = i.rootCauseServiceId ? nameOf(i.rootCauseServiceId) : 'unknown';
  return (
    <div className={`mob-card inc ${i.endedAt === null ? 'live' : ''}`} onClick={() => setOpen((o) => !o)}>
      <div className="mob-inc-top"><b>{cause}</b><span className="mob-badge" style={{ color: ['critical', 'high'].includes(String(i.severity).toLowerCase()) ? COLOR.critical : COLOR.degraded }}>{String(i.severity).toLowerCase()}</span></div>
      <small>{i.endedAt === null ? 'Active' : 'Resolved'} · since {new Date(i.startedAt).toLocaleTimeString()} · confidence {String(i.confidence)}</small>
      <p>{i.explanation?.whatHappened ?? i.symptoms?.[0] ?? 'Abnormal behaviour detected.'}</p>
      {open && (<>
        {i.explanation?.why && <p className="why">{i.explanation.why}</p>}
        {i.affectedServices?.length > 0 && <p><small>Affected:</small> {i.affectedServices.slice(0, 8).map(nameOf).join(', ')}</p>}
        {i.candidateCauses?.length > 1 && <p><small>Other candidates:</small> {i.candidateCauses.slice(1, 4).map((c) => c.serviceName).join(', ')}</p>}
        {i.remediationGuide?.length > 0 && <ol>{i.remediationGuide.slice(0, 3).map((r, n) => <li key={n}>{r}</li>)}</ol>}
      </>)}
      <small className="mob-more">{open ? 'Tap to collapse' : 'Tap for details'}</small>
    </div>
  );
}

interface Host { targetId: string; displayName: string; ip: string; hasTunnels: boolean; tunnelUp: boolean; links: { id: string; label: string; url: string; ready: boolean; note?: string }[] }
function InstallCard() {
  return (<><h3 className="mob-h">Install as an app</h3><div className="mob-card"><InstallApp /></div></>);
}

function More({ who, version, status, onSignOut, onDesktop, onOverlay }: { onOverlay: (o: Overlay) => void; who: string | null; version: string | null; status?: string; onSignOut: () => void; onDesktop: () => void }) {
  const [hosts, setHosts] = useState<Host[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const load = useCallback(async () => { try { const r = await fetch('/api/consoles'); if (r.ok) setHosts(await r.json()); } catch { /* keep the last list */ } }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (t: string, what: 'open' | 'close') => {
    setBusy(`${what}${t}`);
    try { const r = await fetch(`/api/consoles/${encodeURIComponent(t)}/${what}`, { method: 'POST' }); const j = await r.json(); setMsg((m) => ({ ...m, [t]: what === 'open' ? j.message : '' })); } catch { setMsg((m) => ({ ...m, [t]: 'could not reach the server' })); }
    setBusy(null); await load();
  };
  return (
    <>
      <Tools onOverlay={onOverlay} />
      <h3 className="mob-h">Consoles &amp; links</h3>
      {(hosts ?? []).map((h) => (
        <div className="mob-card" key={h.targetId}>
          <div className="mob-inc-top"><b>{h.displayName}</b><small>{h.ip}</small></div>
          {h.hasTunnels && <button className="mob-btn" disabled={busy !== null} onClick={() => void act(h.targetId, h.tunnelUp ? 'close' : 'open')}>{busy ? 'Working…' : h.tunnelUp ? 'Close tunnels' : 'Open tunnels'}</button>}
          {msg[h.targetId] && <small className="warn">{msg[h.targetId]}</small>}
          <div className="mob-links">{h.links.map((l) => <a key={l.id} href={l.url} target="_blank" rel="noreferrer" className={l.ready ? '' : 'off'}>{l.label}</a>)}</div>
        </div>
      ))}
      {hosts && hosts.length === 0 && <div className="mob-card"><p>No hosts yet.</p></div>}
      <InstallCard />
      <h3 className="mob-h">App</h3>
      <div className="mob-card">
        <button className="mob-btn" onClick={onDesktop}><Activity size={16} /> Open the full desktop view (3D, add project)</button>
        {who && <button className="mob-btn ghost" onClick={onSignOut}>Sign out ({who})</button>}
        <small>Overall status: {status ?? 'unknown'}{version ? ` · running ${version}` : ''}</small>
      </div>
    </>
  );
}

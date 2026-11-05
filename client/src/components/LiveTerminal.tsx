import { useEffect, useMemo, useRef, useState } from 'react';
import type { ServiceNode, Target } from '../types';
import type { LiveEvent } from '../hooks/useLiveFeed';
import { FEED_MEANING } from './statusGuide';

const TONE: Record<LiveEvent['tone'], string> = { ok: 'var(--color-healthy)', warn: 'var(--color-degraded)', bad: 'var(--color-critical)', info: 'var(--color-text-muted)' };
const STATUS_COLOR: Record<string, string> = { healthy: 'var(--color-healthy)', degraded: 'var(--color-degraded)', critical: 'var(--color-critical)', unknown: 'var(--color-unknown)' };
const hms = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });
const rate = (v?: number) => (typeof v !== 'number' ? '–' : v >= 1048576 ? `${(v / 1048576).toFixed(1)} MB/s` : v >= 1024 ? `${(v / 1024).toFixed(1)} KB/s` : `${Math.round(v)} B/s`);
const ORDER = ['critical', 'degraded', 'unknown', 'healthy'];

/** What is happening right now, for the selected project (or all of them): a summary line, a running list of events, or a live table of services. */
export function LiveTerminal({ events, services, targets, project }: { events: LiveEvent[]; services: ServiceNode[]; targets: Target[]; project: string }) {
  const [view, setView] = useState<'events' | 'services'>('events');
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [follow, setFollow] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const scoped = project === 'ALL';
  const mine = useMemo(() => services.filter((s) => scoped || s.project === project), [services, scoped, project]);
  const shown = useMemo(() => events.filter((e) => (scoped || e.project === project || e.project === 'all') && (!onlyProblems || e.tone === 'bad' || e.tone === 'warn')), [events, scoped, project, onlyProblems]);

  useEffect(() => { if (follow && view === 'events' && box.current) box.current.scrollTop = box.current.scrollHeight; }, [shown, follow, view]);

  const count = (st: string) => mine.filter((s) => s.status === st).length;
  const avg = (f: (s: ServiceNode) => number) => (mine.length ? mine.reduce((a, s) => a + f(s), 0) / mine.length : 0);
  const tgt = targets.find((t) => t.targetId === project);
  const feedKey = tgt ? tgt.status : 'LIVE';
  const feed = FEED_MEANING[feedKey] ?? FEED_MEANING.LIVE;
  const mono = { fontFamily: 'var(--font-mono)' } as const;
  const chip = (on: boolean) => ({ ...mono, fontSize: 11, padding: '2px 8px', borderRadius: 6, border: '1px solid var(--color-border)', background: on ? 'rgba(138,180,255,.14)' : 'transparent', color: on ? 'var(--color-text-main)' : 'var(--color-text-muted)', cursor: 'pointer' }) as const;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, ...mono, fontSize: 12 }}>
      <div style={{ padding: '8px 14px', borderBottom: '1px solid var(--color-border)', display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'center' }}>
        <span title={feed.text} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--color-text-main)', fontWeight: 600 }}>
          <i className="mm-dot" style={{ background: feed.color }} />{scoped ? 'All projects' : project} <span style={{ color: feed.color, fontWeight: 500 }}>{tgt ? feed.label : ''}</span>
        </span>
        <span style={{ color: 'var(--color-text-muted)' }}>{mine.length} services</span>
        <span style={{ color: STATUS_COLOR.healthy }}>{count('healthy')} ok</span>
        <span style={{ color: count('degraded') ? STATUS_COLOR.degraded : 'var(--color-text-dim)' }}>{count('degraded')} degraded</span>
        <span style={{ color: count('critical') ? STATUS_COLOR.critical : 'var(--color-text-dim)' }}>{count('critical')} critical</span>
        <span style={{ color: 'var(--color-text-dim)' }}>CPU {avg((s) => Math.min(s.metrics?.cpuOfAllowance ?? s.metrics?.cpu ?? 0, 100)).toFixed(0)}% · mem {avg((s) => s.metrics?.memoryPercent ?? 0).toFixed(0)}%</span>
      </div>
      <div style={{ padding: '6px 14px', display: 'flex', gap: 6, alignItems: 'center', borderBottom: '1px solid var(--color-border)' }}>
        <button style={chip(view === 'events')} onClick={() => setView('events')}>Events</button>
        <button style={chip(view === 'services')} onClick={() => setView('services')}>Services</button>
        {view === 'events' && <button style={{ ...chip(onlyProblems), marginLeft: 'auto' }} onClick={() => setOnlyProblems((v) => !v)} title="Show only warnings and failures">Problems only</button>}
        {view === 'events' && <button style={chip(follow)} onClick={() => setFollow((v) => !v)} title="Keep scrolling to the newest line">Follow</button>}
      </div>

      {view === 'events' ? (
        <div ref={box} onScroll={(e) => { const el = e.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight > 40 && follow) setFollow(false); }}
          style={{ flex: 1, overflowY: 'auto', padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 1 }}>
          {shown.length === 0 && <div style={{ color: 'var(--color-text-dim)', padding: '18px 0', lineHeight: 1.6 }}>Waiting for activity. Services changing health, links failing or recovering and incidents opening or closing appear here as they happen{onlyProblems ? ' (problems only is on)' : ''}.</div>}
          {shown.map((e) => (
            <div key={e.id} style={{ display: 'grid', gridTemplateColumns: '62px auto 1fr', gap: 8, alignItems: 'baseline' }}>
              <span style={{ color: 'var(--color-text-dim)' }}>{hms(e.t)}</span>
              {scoped ? <span style={{ color: 'var(--color-text-dim)' }}>{e.project}</span> : <span />}
              <span style={{ color: TONE[e.tone], wordBreak: 'break-word' }}>{e.text}</span>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ flex: 1, overflow: 'auto', padding: '4px 0' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
            <thead><tr style={{ color: 'var(--color-text-dim)', textAlign: 'left' }}>
              <th style={{ padding: '4px 14px', fontWeight: 500 }}>Service</th><th style={{ padding: '4px 6px', fontWeight: 500 }}>CPU</th><th style={{ padding: '4px 6px', fontWeight: 500 }}>Mem</th><th style={{ padding: '4px 14px 4px 6px', fontWeight: 500 }}>Net in / out</th>
            </tr></thead>
            <tbody>
              {[...mine].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || (b.metrics?.cpu ?? 0) - (a.metrics?.cpu ?? 0)).map((s) => (
                <tr key={s.id} style={{ borderTop: '1px solid var(--color-border)' }}>
                  <td style={{ padding: '4px 14px', whiteSpace: 'nowrap' }}><i className="mm-dot" style={{ background: STATUS_COLOR[s.status] ?? STATUS_COLOR.unknown, marginRight: 7 }} />{scoped ? `${s.project}/` : ''}{s.name.replace(/^[a-z0-9-]+:/i, '')}</td>
                  <td style={{ padding: '4px 6px', color: (s.metrics?.cpu ?? 0) > 80 ? 'var(--color-degraded)' : 'var(--color-text-main)' }}>{(s.metrics?.cpuOfAllowance ?? s.metrics?.cpu ?? 0).toFixed(0)}%</td>
                  <td style={{ padding: '4px 6px', color: (s.metrics?.memoryPercent ?? 0) > 80 ? 'var(--color-degraded)' : 'var(--color-text-main)' }}>{(s.metrics?.memoryPercent ?? 0).toFixed(0)}%</td>
                  <td style={{ padding: '4px 14px 4px 6px', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>{rate(s.metrics?.networkRxRate)} / {rate(s.metrics?.networkTxRate)}</td>
                </tr>
              ))}
              {mine.length === 0 && <tr><td colSpan={4} style={{ padding: '18px 14px', color: 'var(--color-text-dim)' }}>No services reported for this project yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

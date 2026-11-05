import { useEffect, useRef, useState } from 'react';
import type { Node, Edge } from '@xyflow/react';
import type { ServiceNode, DependencyEdge, Target } from '../types';

export interface LiveEvent { id: number; t: number; project: string; tone: 'ok' | 'warn' | 'bad' | 'info'; text: string }
const MAX = 400;
const clean = (name: string) => name.replace(/^[a-z0-9-]+:/i, '');

/**
 * A running list of what is happening, per project, built from the live updates the dashboard already receives:
 * services changing health, appearing or disappearing, links failing or recovering, a project's data going stale,
 * incidents opening and closing, and the browser's own connection to the server.
 */
export function useLiveFeed(nodes: Node[], edges: Edge[], targets: Target[], isConnected: boolean): LiveEvent[] {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const seq = useRef(0);
  const prev = useRef({ nodes: new Map<string, { status: string; project: string; name: string }>(), edges: new Map<string, string>(), targets: new Map<string, string>(), started: false, conn: null as boolean | null });
  const incidents = useRef(new Map<string, { open: boolean; root: string | null }>());
  const push = (list: Omit<LiveEvent, 'id' | 't'>[]) => {
    if (!list.length) return;
    const t = Date.now();
    setEvents((e) => [...e, ...list.map((x) => ({ ...x, id: ++seq.current, t }))].slice(-MAX));
  };

  useEffect(() => {
    const p = prev.current; const out: Omit<LiveEvent, 'id' | 't'>[] = [];
    const cur = new Map<string, { status: string; project: string; name: string }>();
    for (const n of nodes) { const d = n.data as unknown as ServiceNode; cur.set(n.id, { status: d.status, project: d.project, name: clean(d.name) }); }
    if (!p.started) {
      if (cur.size) {
        const projects = new Set([...cur.values()].map((v) => v.project));
        out.push({ project: 'all', tone: 'info', text: `Watching ${cur.size} services in ${projects.size} project${projects.size === 1 ? '' : 's'}` });
        for (const proj of projects) {
          const l = [...cur.values()].filter((v) => v.project === proj);
          const bad = l.filter((v) => v.status === 'critical' || v.status === 'degraded').length;
          out.push({ project: proj, tone: bad ? 'warn' : 'ok', text: `${l.length} services${bad ? `, ${bad} not healthy` : ', all healthy'}` });
        }
        p.started = true;
      }
    } else {
      for (const [id, v] of cur) {
        const o = p.nodes.get(id);
        if (!o) out.push({ project: v.project, tone: 'info', text: `${v.name} discovered (${v.status})` });
        else if (o.status !== v.status) out.push({ project: v.project, tone: v.status === 'critical' ? 'bad' : v.status === 'degraded' ? 'warn' : v.status === 'healthy' ? 'ok' : 'info', text: `${v.name}  ${o.status} → ${v.status}` });
      }
      for (const [id, o] of p.nodes) if (!cur.has(id)) out.push({ project: o.project, tone: 'info', text: `${o.name} is no longer reported` });
    }
    const curEdges = new Map<string, string>();
    for (const e of edges) {
      const d = e.data as unknown as DependencyEdge & { status?: string };
      const st = String(d?.status ?? 'unknown'); curEdges.set(e.id, st);
      const o = p.edges.get(e.id);
      if (p.started && o !== undefined && o !== st && (st === 'failed' || st === 'degraded' || o === 'failed' || o === 'degraded')) {
        const a = cur.get(e.source), b = cur.get(e.target);
        out.push({ project: a?.project ?? b?.project ?? 'all', tone: st === 'failed' ? 'bad' : st === 'degraded' ? 'warn' : 'ok', text: `link ${a?.name ?? clean(e.source)} → ${b?.name ?? clean(e.target)}  ${o} → ${st}` });
      }
    }
    const curT = new Map<string, string>();
    for (const t of targets) {
      curT.set(t.targetId, t.status);
      const o = p.targets.get(t.targetId);
      if (p.started && o !== undefined && o !== t.status) out.push({ project: t.targetId, tone: t.status === 'LIVE' ? 'ok' : t.status === 'STALE' ? 'warn' : 'bad', text: `data feed ${o} → ${t.status}` });
    }
    p.nodes = cur; p.edges = curEdges; p.targets = curT;
    push(out);
  }, [nodes, edges, targets]);

  useEffect(() => {
    const p = prev.current;
    if (p.conn !== null && p.conn !== isConnected) push([{ project: 'all', tone: isConnected ? 'ok' : 'bad', text: isConnected ? 'Reconnected to the mapper server' : 'Lost the connection to the mapper server, retrying' }]);
    p.conn = isConnected;
  }, [isConnected]);

  useEffect(() => {
    let off = false;
    const load = async () => {
      try {
        const r = await fetch('/api/incidents'); if (!r.ok) return;
        const list = (await r.json()) as { id: string; targetId: string; endedAt: string | null; rootCauseServiceId: string | null; severity: string; affectedServices?: string[]; confidence?: string }[];
        if (off || !Array.isArray(list)) return;
        const seen = new Set<string>(); const out: Omit<LiveEvent, 'id' | 't'>[] = [];
        for (const i of list) {
          seen.add(i.id); const was = incidents.current.get(i.id); const open = i.endedAt === null;
          const root = i.rootCauseServiceId ? clean(i.rootCauseServiceId) : 'not yet named';
          if (!was && open) out.push({ project: i.targetId, tone: 'bad', text: `INCIDENT opened: root cause ${root} (${String(i.confidence ?? '').toLowerCase() || 'unknown'} confidence), ${i.affectedServices?.length ?? 0} affected` });
          else if (was && was.open && !open) out.push({ project: i.targetId, tone: 'ok', text: `incident closed (root cause was ${root})` });
          else if (was && open && was.root !== i.rootCauseServiceId && i.rootCauseServiceId) out.push({ project: i.targetId, tone: 'warn', text: `incident root cause is now ${root}` });
          incidents.current.set(i.id, { open, root: i.rootCauseServiceId });
        }
        for (const [id, v] of incidents.current) if (!seen.has(id) && v.open) { incidents.current.set(id, { ...v, open: false }); out.push({ project: 'all', tone: 'ok', text: `incident ${id.replace(/^inc-/, '')} closed` }); }
        push(out);
      } catch { /* the server may be restarting; try again next time */ }
    };
    void load(); const t = setInterval(load, 5000);
    return () => { off = true; clearInterval(t); };
  }, []);

  return events;
}


/** What the host agents are doing (SSH established, discovery results, warnings), read from the server's in-memory agent log. */
export function useAgentLog(): LiveEvent[] {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const since = useRef(0);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch(`/api/agent-log?since=${since.current}`);
        if (r.ok) {
          const j: { entries: { id: number; t: number; project: string; tone: LiveEvent['tone']; text: string }[]; last: number } = await r.json();
          if (j.last < since.current) since.current = 0;       // the server restarted: start over
          else if (j.entries.length) {
            since.current = j.last;
            setEvents((e) => [...e, ...j.entries.map((x) => ({ id: 1_000_000_000 + x.id, t: x.t, project: x.project, tone: x.tone, text: `agent  ${x.text}` }))].slice(-MAX));
          }
        }
      } catch { /* the server is not reachable right now; try again */ }
      if (!stop) timer = window.setTimeout(tick, 3000);
    };
    let timer = window.setTimeout(tick, 0);
    return () => { stop = true; window.clearTimeout(timer); };
  }, []);
  return events;
}

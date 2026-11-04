#!/usr/bin/env node
'use strict';
/**
 * Lets the mapper map itself. The server that runs the mapper has no Docker: its parts are systemd services
 * (nginx, the sign-in service, the mapper, the traffic generator). This collector reads their state from systemd and posts it to the
 * mapper's own /api/ingest, the same way the remote collector does for a Docker host, as the project "mapper".
 *
 *   node deploy/self-collector.cjs          (run by the mapper-self systemd unit; needs INGEST_TOKEN from /etc/mapper.env)
 *
 * Status comes from systemd (active / activating / failed), CPU from the unit's cgroup counter, memory from MemoryCurrent, restarts
 * from NRestarts. The links are the ones nginx.conf and the services' own configuration declare.
 */
const { execFileSync } = require('node:child_process');

const TARGET = process.env.SELF_TARGET || 'mapper';
const URL = process.env.MAPPER_URL || 'http://127.0.0.1:3001';
const TOKEN = process.env.INGEST_TOKEN || '';
const EVERY_MS = Number(process.env.SELF_INTERVAL_MS || 5000);
const IP = process.env.SELF_PUBLIC_IP || '';

// name -> [systemd unit, type, port]
const SERVICES = {
  nginx: ['nginx.service', 'gateway', 80],
  'mapper-auth': ['mapper-auth.service', 'service', 3099],
  mapper: ['mapper.service', 'service', 3001],
  'traffic-gen': ['traffic-gen.service', 'service', 4400],
};
// who calls whom, from deploy/nginx.conf and the mapper itself
const LINKS = [['nginx', 'mapper-auth'], ['nginx', 'mapper'], ['mapper', 'traffic-gen']];

const prev = new Map();
const cores = Math.max(1, require('node:os').cpus().length);

function show(unit) {
  const out = execFileSync('systemctl', ['show', unit, '-p', 'ActiveState', '-p', 'SubState', '-p', 'MemoryCurrent', '-p', 'CPUUsageNSec', '-p', 'NRestarts', '-p', 'ActiveEnterTimestampMonotonic', '-p', 'MainPID'], { encoding: 'utf8', timeout: 5000 });
  return Object.fromEntries(out.trim().split('\n').map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1)]; }));
}
const num = (v) => (/^\d+$/.test(v) && v !== '18446744073709551615' ? Number(v) : undefined);
const totalMem = require('node:os').totalmem();

function collect() {
  const now = Date.now();
  const nodes = [], metrics = [], states = {};
  for (const [name, [unit, type, port]] of Object.entries(SERVICES)) {
    let s;
    try { s = show(unit); } catch { s = { ActiveState: 'unknown', SubState: 'unknown' }; }
    const active = s.ActiveState === 'active';
    const status = active ? 'healthy' : s.ActiveState === 'activating' || s.ActiveState === 'reloading' ? 'degraded' : s.ActiveState === 'unknown' ? 'unknown' : 'critical';
    states[name] = status;
    const mem = num(s.MemoryCurrent), cpuNs = num(s.CPUUsageNSec), restarts = num(s.NRestarts) ?? 0;
    const p = prev.get(name);
    let cpu;
    if (p && cpuNs !== undefined && p.cpuNs !== undefined && now > p.t) cpu = Math.max(0, Math.round(((cpuNs - p.cpuNs) / 1e6 / (now - p.t)) * 1000) / 10);   // percent of one core
    const restartDelta = p ? Math.max(0, restarts - p.restarts) : 0;
    prev.set(name, { t: now, cpuNs, restarts });
    const id = `${TARGET}:${name}`;
    nodes.push({
      id, name, type, project: TARGET, status,
      metadata: { unit, state: s.ActiveState, subState: s.SubState, ports: [String(port)], restartCount: restarts, image: 'systemd', ...(active ? {} : { statusReason: `service is ${s.ActiveState} (${s.SubState})` }) },
    });
    if (active) {
      metrics.push({
        nodeId: id,
        snapshot: {
          timestamp: new Date().toISOString(), cpu, memory: mem, memoryPercent: mem !== undefined ? Math.round((mem / totalMem) * 1000) / 10 : undefined,
          restartCount: restarts, restartDelta, cpuAllowanceCores: cores,
        },
      });
    }
  }
  const edges = LINKS.map(([a, b]) => ({
    id: `${TARGET}:${a}->${TARGET}:${b}`, source: `${TARGET}:${a}`, target: `${TARGET}:${b}`, type: 'dependency',
    declared: true, observed: states[a] === 'healthy' && states[b] === 'healthy', evidenceSources: ['nginx-config', 'systemd'],
    status: states[a] === 'healthy' && states[b] === 'healthy' ? 'active' : 'unknown',
  }));
  return { nodes, edges, metrics };
}

async function tick() {
  try {
    const { nodes, edges, metrics } = collect();
    const res = await fetch(`${URL}/api/ingest`, {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({
        schemaVersion: '1.0', targetId: TARGET, collectorId: `systemd-collector-${TARGET}`, hostIp: IP || undefined,
        timestamp: new Date().toISOString(), source: 'remote-collector', capabilities: ['metrics', 'systemd-discovery'],
        events: { nodes, edges, metrics, interactions: [], connectionEvents: [] },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error(`ingest answered ${res.status}`);
  } catch (e) { console.error(`ingest failed: ${e.message}`); }
  setTimeout(tick, EVERY_MS);
}

if (!TOKEN) { console.error('INGEST_TOKEN is not set (it is in /etc/mapper.env)'); process.exit(1); }
console.log(`mapping ${Object.keys(SERVICES).join(', ')} as project "${TARGET}" every ${EVERY_MS} ms`);
tick();

import { useState, useEffect, useMemo, type CSSProperties } from 'react';
import { AlertTriangle, Inbox } from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ScatterChart, Scatter, ReferenceLine, ZAxis } from 'recharts';
import type { Node, Edge } from '@xyflow/react';
import type { ServiceNode, DependencyEdge } from '../types';
import { pageRootStyle } from './ProjectSections';

interface AnalyticsViewProps {
  nodes: Node[];
  edges: Edge[];
  selectedProject: string;
  /** Rendered inside a per-project stack: the wrapper owns scroll + height. */
  embedded?: boolean;
}

const TONE = { healthy: '#3ecf8e', degraded: '#e8a33d', critical: '#ef5f67', unknown: '#6b7079', accent: '#8ab4ff' } as const;
const tipStyle = { background: '#1a1d22', border: '1px solid rgba(255,255,255,.12)', borderRadius: 8, fontSize: 12, color: '#ecedef' } as const;
const axisTick = { fill: '#8b9098', fontSize: 11 } as const;
const riskColor = (p: number) => (p >= 0.7 ? TONE.critical : p >= 0.4 ? TONE.degraded : TONE.healthy);

export function AnalyticsView({ nodes, edges, selectedProject, embedded = false }: AnalyticsViewProps) {
  const [rcaData, setRcaData] = useState<any>(null);
  const [incidentCount, setIncidentCount] = useState(0);

  const serviceNodes = useMemo(() => {
    return nodes
      .map(n => n.data as unknown as ServiceNode)
      .filter(n => {
        if (selectedProject !== 'ALL' && n.project !== selectedProject.toLowerCase()) return false;
        return true;
      });
  }, [nodes, selectedProject]);

  const parsedEdges = useMemo(() => {
    return edges.map(e => e.data as unknown as DependencyEdge);
  }, [edges]);

  useEffect(() => {
    const url = selectedProject !== 'ALL' ? `/api/incidents?targetId=${selectedProject.toLowerCase()}` : '/api/incidents';
    fetch(url)
      .then(res => res.json())
      .then(incidents => {
        setIncidentCount(Array.isArray(incidents) ? incidents.length : 0);
        if (incidents && incidents.length > 0) {
          const inc = incidents[0];
          setRcaData({
            incidentDetected: true,
            timestamp: inc.startedAt,
            primaryRootCauses: inc.candidateCauses?.slice(0, 1).map((c: any) => ({
              nodeId: c.serviceId,
              name: c.serviceName,
              status: 'critical',
              failureReason: inc.explanation?.whatHappened || 'Anomaly detected',
              evidence: inc.evidence ? inc.evidence.map((ev: any) => ev.description) : []
            })) || [],
            blastRadius: {
              affectedServices: inc.affectedServices ? inc.affectedServices.map((id: string) => id.replace(/^(sock-shop|vertikal)-/, '')) : []
            },
            remediationGuide: (inc.remediationGuide && inc.remediationGuide.length > 0) ? inc.remediationGuide.join(' && ') : `docker restart ${inc.rootCauseServiceId}`
          });
        } else {
          setRcaData(null);
        }
      })
      .catch(() => { setRcaData(null); setIncidentCount(0); });
  }, [nodes, edges, selectedProject]);

  // Compute Analytics Metrics
  const analytics = useMemo(() => {
    const total = serviceNodes.length;
    const healthy = serviceNodes.filter(n => n.status === 'healthy').length;
    const degraded = serviceNodes.filter(n => n.status === 'degraded').length;
    const critical = serviceNodes.filter(n => n.status === 'critical').length;

    const healthScore = total > 0 ? Math.round((healthy / total) * 100) : 100;

    const topCpu = [...serviceNodes]
      .sort((a, b) => (b.metrics?.cpu || 0) - (a.metrics?.cpu || 0))
      .slice(0, 5);

    const topMem = [...serviceNodes]
      .sort((a, b) => (b.metrics?.memoryPercent || 0) - (a.metrics?.memoryPercent || 0))
      .slice(0, 5);

    const connectionCounts: Record<string, { node: ServiceNode; degree: number; upstream: number; downstream: number }> = {};
    serviceNodes.forEach(n => {
      connectionCounts[n.id] = { node: n, degree: 0, upstream: 0, downstream: 0 };
    });

    parsedEdges.forEach(e => {
      if (connectionCounts[e.source]) {
        connectionCounts[e.source].degree++;
        connectionCounts[e.source].downstream++;
      }
      if (connectionCounts[e.target]) {
        connectionCounts[e.target].degree++;
        connectionCounts[e.target].upstream++;
      }
    });

    const mostConnected = Object.values(connectionCounts)
      .sort((a, b) => b.degree - a.degree)
      .slice(0, 5);

    const unknown = total - healthy - degraded - critical;
    const withRisk = serviceNodes.filter(n => typeof n.analytics?.failureProbability === 'number');
    const atRisk = withRisk.filter(n => (n.analytics!.failureProbability as number) >= 0.4).length;
    const maxRisk = withRisk.reduce((m, n) => Math.max(m, n.analytics!.failureProbability as number), 0);
    const meanOf = (f: (n: ServiceNode) => number) => (total ? serviceNodes.reduce((a, n) => a + f(n), 0) / total : 0);
    const meanCpu = meanOf(n => Math.min(n.metrics?.cpuOfAllowance ?? n.metrics?.cpu ?? 0, 100));
    const meanMem = meanOf(n => n.metrics?.memoryPercent ?? 0);
    const observedEdges = parsedEdges.filter(e => e.observed).length;
    const coverage = parsedEdges.length ? Math.round((observedEdges / parsedEdges.length) * 100) : 0;
    const riskBars = [...withRisk].sort((a, b) => (b.analytics!.failureProbability as number) - (a.analytics!.failureProbability as number)).slice(0, 8)
      .map(n => ({ name: n.name, pct: Math.round((n.analytics!.failureProbability as number) * 100) }));
    const donut = [
      { name: 'Healthy', value: healthy, color: TONE.healthy }, { name: 'Degraded', value: degraded, color: TONE.degraded },
      { name: 'Critical', value: critical, color: TONE.critical }, { name: 'Unknown', value: unknown, color: TONE.unknown },
    ].filter(d => d.value > 0);
    const scatter = serviceNodes.map(n => ({ name: n.name, cpu: Math.round(Math.min(n.metrics?.cpuOfAllowance ?? n.metrics?.cpu ?? 0, 100) * 10) / 10, mem: Math.round((n.metrics?.memoryPercent ?? 0) * 10) / 10, status: n.status }));
    const typeOrder = ['gateway', 'frontend', 'service', 'database', 'cache', 'queue', 'infrastructure', 'external'];
    const byType = typeOrder.map(t => {
      const g = serviceNodes.filter(n => n.type === t);
      return { type: t, healthy: g.filter(n => n.status === 'healthy').length, degraded: g.filter(n => n.status === 'degraded').length, critical: g.filter(n => n.status === 'critical').length, unknown: g.filter(n => n.status === 'unknown').length, total: g.length };
    }).filter(r => r.total > 0);
    return { total, healthy, degraded, critical, unknown, healthScore, topCpu, topMem, mostConnected, atRisk, maxRisk, meanCpu, meanMem, coverage, observedEdges, riskBars, donut, scatter, byType };
  }, [serviceNodes, parsedEdges]);

  const num: CSSProperties = { fontVariantNumeric: 'tabular-nums' };
  const kpiValue: CSSProperties = { fontSize: '26px', fontWeight: 600, letterSpacing: '-0.02em', marginTop: '8px', color: 'var(--color-text-main)', ...num };
  const kpiSub: CSSProperties = { fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' };
  const cardTitle: CSSProperties = { margin: '0 0 14px 0', fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' };
  const rank: CSSProperties = { fontSize: '12px', color: 'var(--color-text-dim)', width: '18px', flexShrink: 0, ...num };
  const meterColor = (pct: number) => (pct >= 90 ? 'var(--color-critical)' : pct >= 75 ? 'var(--color-degraded)' : '#9aa3b0');
  const meter = (pct: number) => (
    <div style={{ height: '4px', background: 'rgba(255,255,255,.06)', borderRadius: '2px', overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${Math.min(pct, 100)}%`, background: meterColor(pct) }} />
    </div>
  );
  const goodMeter = (pct: number, color: string) => (
    <div style={{ height: '4px', background: 'rgba(255,255,255,.06)', borderRadius: '2px', overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${Math.min(Math.max(pct, 0), 100)}%`, background: color }} />
    </div>
  );
  const emptyList = (
    <div style={{ padding: '20px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', textAlign: 'center' }}>
      <Inbox size={20} strokeWidth={1.75} color="var(--color-text-dim)" />
      <div style={{ fontSize: '13px', color: 'var(--color-text-main)' }}>No services yet</div>
      <div style={{ fontSize: '12px', color: 'var(--color-text-muted)' }}>Rankings appear once services report metrics</div>
    </div>
  );
  const causeCount = rcaData?.primaryRootCauses?.length || 0;

  return (
    <div style={pageRootStyle(embedded)}>
      {/* Root cause analysis incident banner */}
      {rcaData?.incidentDetected && (
        <div className="mm-card" style={{
          padding: '18px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          borderColor: 'rgba(239,95,103,.3)',
          boxShadow: 'inset 2px 0 0 var(--color-critical), var(--shadow-1)',
        }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
              <AlertTriangle size={16} strokeWidth={1.75} color="var(--color-critical)" style={{ marginTop: '1px', flexShrink: 0 }} />
              <div>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>
                  Active incident
                </h3>
                <div style={{ fontSize: '12px', color: 'var(--color-text-muted)', marginTop: '2px', ...num }}>
                  Automated root cause analysis · started {rcaData.timestamp ? new Date(rcaData.timestamp).toLocaleTimeString() : 'now'}
                </div>
              </div>
            </div>
            <span className="mm-chip" style={{ background: 'rgba(239,95,103,.1)', color: 'var(--color-critical)', border: 'none', ...num }}>
              <i className="mm-dot" style={{ background: 'currentColor' }} />
              {causeCount} primary root {causeCount === 1 ? 'cause' : 'causes'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
            {/* Primary root cause */}
            <div style={{ background: 'rgba(255,255,255,.02)', borderRadius: 'var(--radius-md)', padding: '14px 16px', border: '1px solid var(--color-border)' }}>
              <div className="mm-eyebrow">Root cause</div>
              {rcaData.primaryRootCauses?.map((rc: any) => (
                <div key={rc.nodeId} style={{ marginTop: '8px' }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--color-text-main)' }}>{rc.name}</div>
                  <div style={{ fontSize: '12.5px', color: 'var(--color-text-muted)', marginTop: '4px', lineHeight: 1.55 }}>
                    {rc.failureReason}
                  </div>
                  {rc.evidence?.length > 0 && (
                    <ul style={{ margin: '8px 0 0 0', paddingLeft: '16px', fontSize: '12px', color: 'var(--color-text-muted)', lineHeight: 1.6 }}>
                      {rc.evidence.map((ev: string, idx: number) => <li key={idx}>{ev}</li>)}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            {/* Blast radius and remediation */}
            <div style={{ background: 'rgba(255,255,255,.02)', borderRadius: 'var(--radius-md)', padding: '14px 16px', border: '1px solid var(--color-border)' }}>
              <div className="mm-eyebrow">Blast radius and remediation</div>
              <div style={{ marginTop: '8px', fontSize: '13px', color: 'var(--color-text-muted)' }}>
                Impacted services: <span style={{ fontWeight: 500, color: 'var(--color-text-main)' }}>{rcaData.blastRadius?.affectedServices?.join(', ') || 'None'}</span>
              </div>
              <div style={{ marginTop: '12px', fontSize: '12px', color: 'var(--color-text-muted)' }}>Recommended recovery action</div>
              <div style={{ background: 'var(--color-bg-body)', border: '1px solid var(--color-border)', padding: '8px 12px', borderRadius: 'var(--radius-sm)', fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--color-text-main)', marginTop: '6px', wordBreak: 'break-all' }}>
                {rcaData.remediationGuide || 'docker start container'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Key figures */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(168px, 1fr))', gap: '16px' }}>
        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <div className="mm-eyebrow">System health index</div>
          <div style={kpiValue}>{analytics.healthScore} <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-muted)' }}>/ 100</span></div>
          <div style={{ marginTop: 8 }}>{goodMeter(analytics.healthScore, analytics.healthScore > 80 ? TONE.healthy : analytics.healthScore > 50 ? TONE.degraded : TONE.critical)}</div>
          <div style={kpiSub}><i className="mm-dot" style={{ background: analytics.healthScore > 80 ? 'var(--color-healthy)' : analytics.healthScore > 50 ? 'var(--color-degraded)' : 'var(--color-critical)' }} />{analytics.healthy} of {analytics.total} services healthy</div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <div className="mm-eyebrow">Services</div>
          <div style={kpiValue}>{analytics.total}</div>
          <div style={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 8, background: 'rgba(255,255,255,.06)' }}>
            {analytics.donut.map(d => <div key={d.name} title={`${d.name}: ${d.value}`} style={{ width: `${(d.value / Math.max(analytics.total, 1)) * 100}%`, background: d.color }} />)}
          </div>
          <div style={{ ...kpiSub, flexWrap: 'wrap', gap: '4px 12px' }}>
            <span style={{ color: TONE.healthy }}>{analytics.healthy} healthy</span>
            <span style={{ color: analytics.degraded ? TONE.degraded : 'var(--color-text-dim)' }}>{analytics.degraded} degraded</span>
            <span style={{ color: analytics.critical ? TONE.critical : 'var(--color-text-dim)' }}>{analytics.critical} critical</span>
          </div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <div className="mm-eyebrow">Open incidents</div>
          <div style={{ ...kpiValue, color: incidentCount ? 'var(--color-critical)' : 'var(--color-text-main)' }}>{incidentCount}</div>
          <div style={kpiSub}><i className="mm-dot" style={{ background: incidentCount ? 'var(--color-critical)' : 'var(--color-healthy)' }} />{incidentCount ? (rcaData?.primaryRootCauses?.[0]?.name ? `Root cause: ${rcaData.primaryRootCauses[0].name}` : 'Root cause analysis running') : 'No active incident'}</div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <div className="mm-eyebrow">At risk of failing</div>
          <div style={{ ...kpiValue, color: analytics.atRisk ? 'var(--color-degraded)' : 'var(--color-text-main)' }}>{analytics.atRisk}</div>
          <div style={kpiSub}><i className="mm-dot" style={{ background: riskColor(analytics.maxRisk) }} />Highest predicted risk {Math.round(analytics.maxRisk * 100)}%</div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <div className="mm-eyebrow">Resource load (average)</div>
          <div style={kpiValue}>{analytics.meanCpu.toFixed(0)}<span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-muted)' }}>% CPU</span></div>
          <div style={{ marginTop: 8 }}>{meter(analytics.meanCpu)}</div>
          <div style={kpiSub}>{analytics.meanMem.toFixed(0)}% memory across {analytics.total} services</div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <div className="mm-eyebrow">Link evidence</div>
          <div style={kpiValue}>{analytics.coverage}<span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--color-text-muted)' }}>% observed</span></div>
          <div style={{ marginTop: 8 }}>{goodMeter(analytics.coverage, TONE.accent)}</div>
          <div style={kpiSub}>{analytics.observedEdges} of {parsedEdges.length} links seen in live traffic</div>
        </div>
      </div>

      {/* Charts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 430px), 1fr))', gap: '16px' }}>
        <div className="mm-card" style={{ padding: '18px 20px', minWidth: 0 }}>
          <h3 style={cardTitle}>Service status</h3>
          {analytics.total === 0 ? emptyList : (
            <div style={{ position: 'relative', height: 230 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={analytics.donut} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="88%" paddingAngle={analytics.donut.length > 1 ? 2 : 0} stroke="none" isAnimationActive={false}>
                    {analytics.donut.map(d => <Cell key={d.name} fill={d.color} />)}
                  </Pie>
                  <Tooltip contentStyle={tipStyle} itemStyle={{ color: '#ecedef' }} />
                </PieChart>
              </ResponsiveContainer>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
                <div style={{ fontSize: 28, fontWeight: 600, ...num }}>{analytics.total}</div>
                <div style={{ fontSize: 12, color: 'var(--color-text-muted)' }}>services</div>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: '6px 14px', flexWrap: 'wrap', justifyContent: 'center', marginTop: 8, fontSize: 12, color: 'var(--color-text-muted)' }}>
            {analytics.donut.map(d => <span key={d.name} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><i style={{ width: 8, height: 8, borderRadius: 2, background: d.color, display: 'inline-block' }} />{d.name} {d.value}</span>)}
          </div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px', minWidth: 0 }}>
          <h3 style={cardTitle}>Predicted failure risk</h3>
          {analytics.riskBars.length === 0 ? emptyList : (
            <div style={{ height: 262 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.riskBars} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke="rgba(255,255,255,.06)" />
                  <XAxis type="number" domain={[0, 100]} tick={axisTick} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={96} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tipStyle} cursor={{ fill: 'rgba(255,255,255,.04)' }} formatter={(v) => [`${v}%`, 'Predicted failure']} />
                  <Bar dataKey="pct" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                    {analytics.riskBars.map(r => <Cell key={r.name} fill={riskColor(r.pct / 100)} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div style={{ fontSize: 11.5, color: 'var(--color-text-dim)', marginTop: 6 }}>From the cascade model: a service's own state plus risk arriving through the services it depends on.</div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px', minWidth: 0 }}>
          <h3 style={cardTitle}>CPU against memory</h3>
          {analytics.scatter.length === 0 ? emptyList : (
            <div style={{ height: 262 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 8, right: 16, left: -8, bottom: 4 }}>
                  <CartesianGrid stroke="rgba(255,255,255,.06)" />
                  <XAxis type="number" dataKey="cpu" name="CPU" domain={[0, 100]} tick={axisTick} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} />
                  <YAxis type="number" dataKey="mem" name="Memory" domain={[0, 100]} tick={axisTick} tickFormatter={(v) => `${v}%`} axisLine={false} tickLine={false} />
                  <ZAxis range={[70, 70]} />
                  <ReferenceLine x={80} stroke="rgba(232,163,61,.5)" strokeDasharray="4 4" />
                  <ReferenceLine y={80} stroke="rgba(232,163,61,.5)" strokeDasharray="4 4" />
                  <Tooltip contentStyle={tipStyle} cursor={{ stroke: 'rgba(255,255,255,.2)' }} formatter={(v, n) => [`${v}%`, n]} labelFormatter={() => ''} />
                  <Scatter data={analytics.scatter} isAnimationActive={false}>
                    {analytics.scatter.map(d => <Cell key={d.name} fill={TONE[d.status as keyof typeof TONE] ?? TONE.unknown} fillOpacity={0.85} />)}
                  </Scatter>
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          )}
          <div style={{ fontSize: 11.5, color: 'var(--color-text-dim)', marginTop: 6 }}>Each dot is a service; dashed lines mark 80%. Colour is its health.</div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px', minWidth: 0 }}>
          <h3 style={cardTitle}>Health by kind of service</h3>
          {analytics.byType.length === 0 ? emptyList : (
            <div style={{ height: 262 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.byType} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="rgba(255,255,255,.06)" />
                  <XAxis dataKey="type" tick={axisTick} axisLine={false} tickLine={false} interval={0} angle={analytics.byType.length > 5 ? -25 : 0} textAnchor={analytics.byType.length > 5 ? 'end' : 'middle'} height={analytics.byType.length > 5 ? 48 : 24} />
                  <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tipStyle} cursor={{ fill: 'rgba(255,255,255,.04)' }} />
                  <Bar dataKey="healthy" stackId="s" fill={TONE.healthy} isAnimationActive={false} />
                  <Bar dataKey="degraded" stackId="s" fill={TONE.degraded} isAnimationActive={false} />
                  <Bar dataKey="critical" stackId="s" fill={TONE.critical} isAnimationActive={false} />
                  <Bar dataKey="unknown" stackId="s" fill={TONE.unknown} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Analytics ranking grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <h3 style={cardTitle}>Most connected services</h3>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {analytics.mostConnected.length === 0 && emptyList}
            {analytics.mostConnected.map((item, i) => (
              <div key={item.node.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 0', borderTop: i === 0 ? 'none' : '1px solid var(--color-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                  <span style={rank}>{i + 1}</span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: '13px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.node.name}</div>
                    <div style={{ fontSize: '11.5px', color: 'var(--color-text-dim)', ...num }}>{item.upstream} upstream · {item.downstream} downstream</div>
                  </div>
                </div>
                <span style={{ fontSize: '12.5px', color: 'var(--color-text-muted)', flexShrink: 0, ...num }}>
                  <span style={{ color: 'var(--color-text-main)', fontWeight: 500 }}>{item.degree}</span> edges
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <h3 style={cardTitle}>Top CPU load</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {analytics.topCpu.length === 0 && emptyList}
            {analytics.topCpu.map((node, i) => {
              const cpu = node.metrics?.cpu || 0;
              return (
                <div key={node.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px', fontSize: '13px', marginBottom: '6px' }}>
                    <span style={{ display: 'flex', alignItems: 'baseline', gap: '10px', minWidth: 0 }}>
                      <span style={rank}>{i + 1}</span>
                      <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.name}</span>
                    </span>
                    <span style={{ color: 'var(--color-text-main)', ...num }}>{cpu.toFixed(1)}%</span>
                  </div>
                  <div style={{ paddingLeft: '28px' }}>{meter(cpu)}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mm-card" style={{ padding: '18px 20px' }}>
          <h3 style={cardTitle}>Top memory usage</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {analytics.topMem.length === 0 && emptyList}
            {analytics.topMem.map((node, i) => {
              const mem = node.metrics?.memoryPercent || 0;
              return (
                <div key={node.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '12px', fontSize: '13px', marginBottom: '6px' }}>
                    <span style={{ display: 'flex', alignItems: 'baseline', gap: '10px', minWidth: 0 }}>
                      <span style={rank}>{i + 1}</span>
                      <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{node.name}</span>
                    </span>
                    <span style={{ color: 'var(--color-text-main)', ...num }}>{mem.toFixed(1)}%</span>
                  </div>
                  <div style={{ paddingLeft: '28px' }}>{meter(mem)}</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

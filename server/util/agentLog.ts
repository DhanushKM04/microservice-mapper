/**
 * What the mapper's per-host agents are doing, kept in memory so a browser that opens later still sees it: "SSH connection
 * established", "Discovery done - 27 services found", "Telemetry warning: ...". The agents already printed these lines to the
 * server log and pushed them to browsers that happened to be connected at that moment; nothing was kept, so the Terminal's Live view
 * (which is built from the dashboard's own updates) never showed any of it.
 */
export interface AgentLogEntry { id: number; t: number; project: string; tone: 'ok' | 'warn' | 'bad' | 'info'; text: string }

const MAX = 1000;
const entries: AgentLogEntry[] = [];
let seq = 0;

const BAD = /(failed|failure|refused|timed out|timeout|unreachable|not reachable|could not|cannot|lost|unavailable|error|no response|reconnecting)/i;
const WARN = /(warning|skipped|not restarting|keeping previous|crash|no longer|stale)/i;
const OK = /(established|connected|done|found|available|restarted|receiving|registered)/i;

export function recordAgentLog(raw: string, project?: string): void {
  for (const line of String(raw).split('\n')) {
    const m = /^\s*\[Agent:([^\]]+)\]\s*(.*)$/.exec(line);
    const text = (m ? m[2] : line).trim();
    if (!text) continue;
    const proj = project ?? m?.[1] ?? 'all';
    const tone = BAD.test(text) ? 'bad' : WARN.test(text) ? 'warn' : OK.test(text) ? 'ok' : 'info';
    entries.push({ id: ++seq, t: Date.now(), project: proj, tone, text: text.slice(0, 400) });
  }
  if (entries.length > MAX) entries.splice(0, entries.length - MAX);
}

export function readAgentLog(sinceId = 0, limit = 400): { entries: AgentLogEntry[]; last: number } {
  const list = entries.filter((e) => e.id > sinceId);
  return { entries: list.slice(-limit), last: seq };
}

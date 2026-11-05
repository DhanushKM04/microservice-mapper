/** One place for what every status word in the dashboard means, so the tooltips, the guide and the pages say the same thing. */
export const FEED_MEANING: Record<string, { label: string; color: string; text: string }> = {
  LIVE: { label: 'Live', color: 'var(--color-healthy)', text: 'The mapper received a sample from this project’s host within the last 2 minutes.' },
  STALE: { label: 'Stale', color: 'var(--color-degraded)', text: 'The last sample is 2 to 5 minutes old: the host is slow or the collector paused. Numbers on screen may be out of date.' },
  OFFLINE: { label: 'Offline', color: 'var(--color-critical)', text: 'Nothing from this host for more than 5 minutes: it may be stopped, unreachable over SSH, or have a new IP address.' },
  'NO DATA': { label: 'No data', color: 'var(--color-unknown)', text: 'The project is added but no sample has arrived yet. Wait one polling cycle (5 seconds) after discovery.' },
  NO_DATA: { label: 'No data', color: 'var(--color-unknown)', text: 'The project is added but no sample has arrived yet. Wait one polling cycle (5 seconds) after discovery.' },
  DISCONNECTED: { label: 'Disconnected', color: 'var(--color-critical)', text: 'This browser lost its connection to the mapper server. It reconnects by itself every few seconds; the data shown is the last it received.' },
};

export const HEALTH_MEANING: { key: string; label: string; color: string; text: string }[] = [
  { key: 'healthy', label: 'Healthy', color: 'var(--color-healthy)', text: 'Running and within its own normal range.' },
  { key: 'degraded', label: 'Degraded', color: 'var(--color-degraded)', text: 'Running but unusually loaded or slow, or restarting. It still answers, so it may be a victim or an early warning.' },
  { key: 'critical', label: 'Critical', color: 'var(--color-critical)', text: 'Stopped, exited, paused or crash-looping: it is not serving requests.' },
  { key: 'unknown', label: 'Unknown', color: 'var(--color-unknown)', text: 'No recent data for this service, so its health cannot be judged.' },
];

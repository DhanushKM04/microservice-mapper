import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';
import { FEED_MEANING, HEALTH_MEANING } from './statusGuide';

/** A "?" button that opens a short, plain explanation of the connection and health words used in the top bar and the 3D view. */
export function StatusGuide() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const r = btn.current?.getBoundingClientRect();
    if (r) setPos({ top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right) });
    const away = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !(t as HTMLElement).closest?.('[data-status-guide]')) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const feed = ['LIVE', 'STALE', 'OFFLINE', 'NO DATA', 'DISCONNECTED'];
  const row = (color: string, label: string, text: string) => (
    <div key={label} style={{ display: 'grid', gridTemplateColumns: '92px 1fr', gap: 10, padding: '6px 0', alignItems: 'baseline' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 12.5 }}><i className="mm-dot" style={{ background: color }} />{label}</span>
      <span style={{ color: 'var(--color-text-muted)', fontSize: 12.5, lineHeight: 1.45 }}>{text}</span>
    </div>
  );
  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      <button ref={btn} className="mm-icon-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="What do these status words mean?" title="What do these status words mean?">
        <CircleHelp size={15} strokeWidth={1.75} />
      </button>
      {open && pos && createPortal(
        <div role="dialog" aria-label="Status guide" data-status-guide style={{
          position: 'fixed', top: pos.top, right: pos.right, width: 'min(460px, calc(100vw - 24px))', maxHeight: '70vh', overflowY: 'auto', zIndex: 5000,
          background: 'var(--color-bg-panel, #111317)', border: '1px solid var(--color-border)', borderRadius: 12, padding: '14px 16px', boxShadow: 'var(--shadow-pop)',
        }}>
          <div className="mm-eyebrow" style={{ marginBottom: 4 }}>Connection (top right chip)</div>
          <div style={{ fontSize: 12, color: 'var(--color-text-dim)', marginBottom: 4 }}>How fresh the data for the selected project is.</div>
          {feed.map((k) => row(FEED_MEANING[k].color, FEED_MEANING[k].label, FEED_MEANING[k].text))}
          <div className="mm-eyebrow" style={{ margin: '12px 0 4px' }}>Service health (counts, dots, colours)</div>
          {HEALTH_MEANING.map((h) => row(h.color, h.label, h.text))}
          <div style={{ fontSize: 12, color: 'var(--color-text-dim)', marginTop: 10, lineHeight: 1.45 }}>
            In the 3D view the dot beside each project is its worst service: green all healthy, amber something degraded, red something critical. The bell counts services that need attention.
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

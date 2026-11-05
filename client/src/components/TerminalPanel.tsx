import { useState, useEffect, useRef } from 'react';
import type { ServiceNode, Target } from '../types';
import type { LiveEvent } from '../hooks/useLiveFeed';
import { LiveTerminal } from './LiveTerminal';

interface TerminalPanelProps {
  logs: string[];
  onCommandSubmit: (cmd: string) => void;
  isActive: boolean;
  /** Live view: what is happening per project, built from the dashboard's own updates. */
  events?: LiveEvent[];
  services?: ServiceNode[];
  targets?: Target[];
  project?: string;
}

export function TerminalPanel({ logs, onCommandSubmit, isActive, events, services, targets, project = 'ALL' }: TerminalPanelProps) {
  const [mode, setMode] = useState<'live' | 'shell'>(events ? 'live' : 'shell');
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && input.trim()) {
      onCommandSubmit(input.trim());
      setInput('');
    }
  };

  const tab = (m: 'live' | 'shell', label: string, hint: string) => (
    <button onClick={() => setMode(m)} title={hint} style={{
      background: mode === m ? 'rgba(138,180,255,.14)' : 'transparent', color: mode === m ? 'var(--color-text-main)' : 'var(--color-text-muted)',
      border: '1px solid var(--color-border)', borderRadius: 6, padding: '2px 10px', fontFamily: 'var(--font-mono)', fontSize: 11.5, cursor: 'pointer',
    }}>{label}</button>
  );

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      background: 'transparent',
      overflow: 'hidden',
      fontFamily: 'var(--font-mono)',
      fontSize: '12px',
      lineHeight: 1.6,
      height: '100%',
      width: '100%'
    }}>
      {events && (
        <div style={{ display: 'flex', gap: 6, padding: '6px 14px', borderBottom: '1px solid var(--color-border)', alignItems: 'center' }}>
          {tab('live', 'Live', 'What is happening right now, per project')}
          {tab('shell', 'Shell', 'Run commands on the selected project\u2019s host over SSH')}
          <span style={{ marginLeft: 'auto', color: 'var(--color-text-dim)', fontSize: 11 }}>{mode === 'live' ? (project === 'ALL' ? 'all projects' : project) : (project === 'ALL' ? 'pick a project' : `ssh \u2192 ${project}`)}</span>
        </div>
      )}
      {events && mode === 'live' ? (
        <div style={{ flex: 1, minHeight: 0 }}><LiveTerminal events={events} services={services ?? []} targets={targets ?? []} project={project} /></div>
      ) : (
      <>

      <div style={{
        flex: 1,
        padding: '12px 20px',
        overflowY: 'auto',
        color: 'var(--color-text-muted)',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px'
      }}>
        {logs.map((log, i) => {
          const isCommand = log.startsWith('$');
          return (
            <div key={i} style={{
              color: log.startsWith('[ERROR]') ? 'var(--color-critical)' :
                     log.startsWith('[SUCCESS]') ? 'var(--color-healthy)' :
                     isCommand ? 'var(--color-text-main)' : 'var(--color-text-muted)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all'
            }}>
              {isCommand ? (
                <>
                  <span style={{ color: 'var(--color-text-dim)' }}>$</span>
                  {log.slice(1)}
                </>
              ) : log}
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {isActive && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          height: '36px',
          padding: '0 20px',
          borderTop: '1px solid var(--color-border)',
          background: 'rgba(255,255,255,0.015)'
        }}>
          <span style={{ color: 'var(--color-text-dim)', marginRight: '8px' }}>$</span>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={project === 'ALL' ? 'Pick a project in the top bar, then run a command on its host' : `Run a command on ${project}`}
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: 'var(--color-text-main)',
              fontFamily: 'var(--font-mono)',
              fontSize: '12px'
            }}
          />
        </div>
      )}
      </>
      )}
    </div>
  );
}

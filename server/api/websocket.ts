import { Server as HttpServer } from 'http';
import { sessionValid } from '../util/auth.js';
import { WebSocketServer, WebSocket } from 'ws';
import { spawn, ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { isSafeHost, isSafeKeyPath, isSafeTargetId, isSafeUser, refusal } from '../util/security.js';

const SENTINEL = '___CMD_DONE___';

function resolveKeyPath(keyPath: string): string {
  let p = keyPath;
  if (p.startsWith('~/') || p.startsWith('~\\')) p = path.join(os.homedir(), p.slice(2));
  return path.resolve(p);
}

export class WebSocketManager {
  private wss: WebSocketServer;
  private sessions: Map<WebSocket, ChildProcess> = new Map();
  private quiet = new WeakSet<ChildProcess>();

  constructor(server: HttpServer) {
    // The handshake is where a web page from another site would try to reach the terminal: browsers do not apply CORS to
    // WebSockets, so the origin, the client address and the Host header are checked here instead.
    this.wss = new WebSocketServer({
      server,
      maxPayload: 256 * 1024,
      verifyClient: (info, done) => {
        const why = refusal(info.req.socket.remoteAddress, info.origin || undefined, info.req.headers.host)
          ?? (sessionValid(info.req.headers.cookie) ? null : 'sign in required');
        if (why) console.warn(`[WS] refused a connection: ${why}`);
        done(!why, 403, 'Forbidden');
      },
    });
    
    this.wss.on('connection', (ws: WebSocket) => {
      console.log('Client connected to WebSocket');
      
      ws.on('message', (message: string) => {
        try {
          const parsed = JSON.parse(message.toString());
          if (parsed.type === 'TERMINAL_EXEC') {
            this.handleTerminalExec(ws, parsed.data);
          }
        } catch (e) {
          console.error('Failed parsing WS message', e);
        }
      });

      ws.on('close', () => {
        console.log('Client disconnected from WebSocket');
        const session = this.sessions.get(ws);
        if (session) {
          session.kill();
          this.sessions.delete(ws);
        }
      });
    });
  }

  private handleTerminalExec(ws: WebSocket, data: { cmd: string, ip?: string, key?: string, targetId?: string }) {
    if (!data || typeof data.cmd !== 'string' || !data.cmd) return;
    // MAPPER_TERMINAL: off = no terminal; hosts = only ssh sessions to the saved projects (no shell on this server); anything else = on.
    const termMode = (process.env.MAPPER_TERMINAL ?? '').toLowerCase();
    if (['0', 'off', 'false', 'no'].includes(termMode)) {
      ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: '\n[The terminal is switched off on this server (MAPPER_TERMINAL=off).]\n' }));
      return;
    }
    if (termMode === 'hosts' && (!data.targetId || data.targetId === 'ALL') && !this.sessions.has(ws)) {
      ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: '\n[Pick a project first (top bar). On this server the terminal opens a session on that project\u2019s host, not on the mapper itself.]\n' }));
      return;
    }
    if (data.cmd.length > 4096 || data.cmd.includes('\0')) return;
    try {
      let session = this.sessions.get(ws);
      
      // Check if existing session is dead/closed
      if (session && (session.killed || session.exitCode !== null || session.stdin?.destroyed)) {
        this.sessions.delete(ws);
        session = undefined;
      }

      if (!session) {
        let spawnCmd = 'bash';
        let spawnArgs = ['--login'];
        
        if (data.targetId) {
          if (!isSafeTargetId(data.targetId)) {
            ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: '\n[Refused: invalid project name.]\n' }));
            return;
          }
          let sshUser = 'ubuntu';
          let targetIp = data.ip;
          let targetKey = data.key;

          try {
            const configPath = path.join(process.cwd(), 'data', 'remote_config.json');
            if (fs.existsSync(configPath)) {
              const remoteConf = JSON.parse(fs.readFileSync(configPath, 'utf8'));
              const tVal = remoteConf[data.targetId];
              if (tVal) {
                targetIp = tVal.ec2PublicIp || targetIp;
                targetKey = tVal.sshKeyPath || targetKey;
                sshUser = tVal.sshUsername || sshUser;
              }
            }
          } catch (e) {
            // Swallowing this silently meant a malformed remote_config.json
            // dropped us onto the DEFAULT ssh host/key without a word, so the
            // terminal connected somewhere the user never asked for.
            console.error('[WS] Could not read remote_config.json; using default SSH params:', (e as Error)?.message ?? e);
          }

          if (targetIp && targetKey) {
            // Host, user and key reach the ssh command line, so a value shaped like an option (-oProxyCommand=...)
            // must never get there. accept-new trusts a host on first contact and refuses it if its key later changes.
            if (!isSafeHost(targetIp) || !isSafeUser(sshUser) || !isSafeKeyPath(targetKey)) {
              ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: '\n[Refused: the host, user or key path for this project looks wrong.]\n' }));
              return;
            }
            spawnCmd = 'ssh';
            const nullArgs = process.platform === 'win32' ? [] : ['-F', '/dev/null'];
            spawnArgs = ['-tt', ...nullArgs, '-i', resolveKeyPath(targetKey), '-o', 'StrictHostKeyChecking=accept-new', '-o', 'BatchMode=no', `${sshUser}@${targetIp}`];
          }
        }

        if (termMode === 'hosts' && spawnCmd !== 'ssh') {
          ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: '\n[That project has no host or key saved, and this server does not open a local shell.]\n' }));
          return;
        }
        session = spawn(spawnCmd, spawnArgs, {
          shell: false,
          stdio: ['pipe', 'pipe', 'pipe']
        });
        
        this.sessions.set(ws, session);

        // A missing ssh binary emits 'error'; unhandled it throws, and the
        // dead session stays in the map so the next command silently writes
        // into a process that isn't there.
        session.on('error', (err) => {
          ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: `\n[Terminal failed to start: ${err.message}]\n` }));
          this.sessions.delete(ws);
        });

        session.stdout?.on('data', (out) => {
          // Drop the end-of-command marker with its exit code (it used to leave the bare number behind) and the one-off echo of the
          // quiet-mode setup line that the remote terminal prints before it switches its own echo off.
          const str = out.toString().replace(/[^\n]*(?:stty -echo|PROMPT_COMMAND='')[^\n]*\n?/g, '');
          if (str.includes(SENTINEL)) {
            const cleanStr = str.replace(new RegExp(`${SENTINEL}\\d*\\r?\\n?`, 'g'), '');
            if (cleanStr) ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: cleanStr }));
          } else {
            ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: str }));
          }
        });
        
        session.stderr?.on('data', (err) => {
          ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: `${err.toString()}` }));
        });
        
        session.on('close', (code) => {
          ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: `\n[Terminal session ended (code ${code}). Next command will open a new session.]\n` }));
          this.sessions.delete(ws);
        });
      }

      // The dashboard prints "$ <command>" itself. The remote terminal used to echo the command a second time and print its prompt and the
      // end-of-command marker, so every command appeared three times with a stray "echo $?". Turn the remote echo and prompt off once per
      // session instead (the first command of a session carries the setup).
      if (session.stdin && !session.stdin.destroyed && !this.quiet.has(session)) {
        this.quiet.add(session);
        session.stdin.write(`stty -echo 2>/dev/null; PS1=''; PS2=''; PROMPT_COMMAND=''\n`);
      }

      if (session.stdin && !session.stdin.destroyed) {
        session.stdin.write(`${data.cmd}\n`);
        session.stdin.write(`echo ${SENTINEL}$?\n`);
      }
    } catch (e: any) {
      ws.send(JSON.stringify({ type: 'TERMINAL_LOG', data: `[SYSTEM ERROR] ${e.message}` }));
    }
  }

  broadcast(type: string, data: any) {
    const payload = JSON.stringify({ type, data });
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }
}
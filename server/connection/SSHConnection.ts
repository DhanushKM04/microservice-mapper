import { readFileSync } from "node:fs";
import { resolveKeyPath } from '../util/platform.js';
import { Client as SSHClient } from "ssh2";
import fs from "node:fs";
import path from "node:path";
import type { Connection } from "./Connection.js";
import type { RemoteCommand, RemoteCommandResult } from "./RemoteCommand.js";
import type { SSHConnectionConfig } from "../models/telemetry/target.js";

/**
 * SSH-backed Connection. The private key is read from disk once at
 * connect() time and never logged, never embedded in config, never
 * transmitted anywhere except to the ssh2 client itself.
 */
export class SSHConnection implements Connection {
  readonly targetId: string;
  private client: SSHClient | null = null;
  private connected = false;

  constructor(
    targetId: string,
    private readonly config: SSHConnectionConfig,
  ) {
    this.targetId = targetId;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<void> {
    const keyPath = resolveKeyPath(this.config.privateKeyPath);
    let privateKey: Buffer;
    try {
      privateKey = readFileSync(keyPath);
    } catch {
      throw new Error(`SSH key not found: ${this.config.privateKeyPath} (looked for ${keyPath}). Set the key path in Add Project.`);
    }
    const passphrase = this.config.passphraseEnvVar
      ? process.env[this.config.passphraseEnvVar]
      : undefined;

    await new Promise<void>((resolve, reject) => {
      const client = new SSHClient();
      client
        .on("ready", () => {
          this.client = client;
          this.connected = true;
          resolve();
        })
        .on("error", (err) => {
          reject(new Error(`SSH connect failed for ${this.targetId}: ${err.message}`));
        })
        .connect({
          host: this.config.host,
          port: this.config.port,
          username: this.config.username,
          privateKey,
          passphrase,
          readyTimeout: this.config.readyTimeoutMs ?? 15_000,
          hostHash: "sha256",
          hostVerifier: (fingerprint: string) => this.verifyHostKey(fingerprint),
        });
    });
  }

  /**
   * Trust on first use. The first key a host shows is pinned in data/known_hosts.json; later connections must show the
   * same one. Without this an attacker on the path (a hostile network, a rebound address) could pose as the host and
   * read the commands and answers. A host that was really rebuilt behind the same address is accepted again once its
   * entry is deleted from that file; MAPPER_HOSTKEY_CHECK=off turns the check off for lab use.
   */
  private verifyHostKey(fingerprint: string): boolean {
    if (["off", "0", "false"].includes((process.env.MAPPER_HOSTKEY_CHECK ?? "").toLowerCase())) return true;
    const file = path.join(process.cwd(), "data", "known_hosts.json");
    const id = `${this.config.host}:${this.config.port ?? 22}`;
    let known: Record<string, string> = {};
    try { known = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* no file yet */ }
    if (Object.prototype.hasOwnProperty.call(known, id)) {
      if (known[id] === fingerprint) return true;
      console.error(`[SSH] HOST KEY CHANGED for ${id}: refusing to connect. If the host was rebuilt on purpose, delete "${id}" from ${file}.`);
      return false;
    }
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      known[id] = fingerprint;
      fs.writeFileSync(file, JSON.stringify(known, null, 2), "utf8");
      console.log(`[SSH] pinned the host key of ${id} (first contact)`);
    } catch (e) {
      console.error("[SSH] could not store the host key:", (e as Error).message);
    }
    return true;
  }

  async execute<T>(cmd: RemoteCommand<T>): Promise<RemoteCommandResult<T>> {
    if (!this.client || !this.connected) {
      throw new Error(`Not connected to target ${this.targetId}`);
    }
    const started = Date.now();

    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let truncated = false;
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({
          name: cmd.name,
          command: cmd.command,
          exitCode: null,
          stdout,
          stderr,
          durationMs: Date.now() - started,
          truncated,
          error: `Command timed out after ${cmd.timeoutMs}ms`,
        });
      }, cmd.timeoutMs);

      this.client!.exec(cmd.command, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          resolve({
            name: cmd.name,
            command: cmd.command,
            exitCode: null,
            stdout: "",
            stderr: "",
            durationMs: Date.now() - started,
            truncated: false,
            error: err.message,
          });
          return;
        }

        stream
          .on("close", (code: number | null) => {
            clearTimeout(timer);
            if (settled) return;
            settled = true;
            let parsed: T | undefined;
            let parseError: string | undefined;
            if (cmd.parser) {
              try {
                parsed = cmd.parser(stdout);
              } catch (e) {
                parseError = e instanceof Error ? e.message : String(e);
              }
            }
            resolve({
              name: cmd.name,
              command: cmd.command,
              exitCode: code,
              stdout,
              stderr,
              durationMs: Date.now() - started,
              truncated,
              parsed,
              error: parseError,
            });
          })
          .on("data", (chunk: Buffer) => {
            if (stdout.length < cmd.maxOutputBytes) {
              stdout += chunk.toString("utf8");
              if (stdout.length > cmd.maxOutputBytes) {
                stdout = stdout.slice(0, cmd.maxOutputBytes);
                truncated = true;
              }
            } else {
              truncated = true;
            }
          })
          .stderr.on("data", (chunk: Buffer) => {
            if (stderr.length < cmd.maxOutputBytes) {
              stderr += chunk.toString("utf8");
            }
          });
      });
    });
  }

  async disconnect(): Promise<void> {
    this.client?.end();
    this.client = null;
    this.connected = false;
  }
}

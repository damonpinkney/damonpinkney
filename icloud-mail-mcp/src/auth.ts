// Single-user OAuth 2.1 authorization server for the remote (HTTP) mode.
//
// Claude's connector flow: register client (DCR) → /authorize shows our login page →
// you type MCP_LOGIN_PASSWORD → code → token. Only the password holder can get a token,
// and only Claude's own callback URLs may receive codes.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Response } from "express";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import {
  InvalidClientMetadataError,
  InvalidGrantError,
  InvalidTokenError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { OAuthClientInformationFull, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";

const ACCESS_TTL_S = 60 * 60; // 1 hour
const REFRESH_TTL_S = 60 * 60 * 24 * 30; // 30 days
const CODE_TTL_MS = 5 * 60 * 1000;
const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

interface TokenRecord {
  clientId: string;
  scopes: string[];
  expiresAt: number; // epoch seconds
  resource?: string;
}

interface State {
  clients: Record<string, OAuthClientInformationFull>;
  /** Keys are SHA-256 hashes: a stolen state file does not yield usable tokens. */
  access: Record<string, TokenRecord>;
  refresh: Record<string, TokenRecord>;
}

interface PendingAuth {
  client: OAuthClientInformationFull;
  params: AuthorizationParams;
  createdAt: number;
}

interface CodeRecord {
  clientId: string;
  params: AuthorizationParams;
  expiresAt: number;
}

export interface AuthOptions {
  password: string;
  stateFile: string;
  /** Hostnames allowed as OAuth redirect targets. */
  allowedRedirectHosts: string[];
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const now = () => Math.floor(Date.now() / 1000);

export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function redirectAllowed(uri: string, hosts: string[]): boolean {
  try {
    const u = new URL(uri);
    const isLocal = u.hostname === "localhost" || u.hostname === "127.0.0.1";
    if (u.protocol !== "https:" && !(isLocal && u.protocol === "http:")) return false;
    return hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export class SingleUserAuthProvider implements OAuthServerProvider {
  private state: State;
  private pending = new Map<string, PendingAuth>();
  private codes = new Map<string, CodeRecord>();
  private failed: number[] = [];

  constructor(private opts: AuthOptions) {
    this.state = this.load();
  }

  // ── persistence ──────────────────────────────────────────────
  private load(): State {
    try {
      const s = JSON.parse(readFileSync(this.opts.stateFile, "utf8")) as State;
      return { clients: s.clients ?? {}, access: s.access ?? {}, refresh: s.refresh ?? {} };
    } catch {
      return { clients: {}, access: {}, refresh: {} };
    }
  }

  private save() {
    const t = now();
    for (const m of [this.state.access, this.state.refresh])
      for (const [k, v] of Object.entries(m)) if (v.expiresAt < t) delete m[k];
    mkdirSync(dirname(this.opts.stateFile), { recursive: true });
    const tmp = `${this.opts.stateFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    renameSync(tmp, this.opts.stateFile);
  }

  // ── client registration (DCR) ────────────────────────────────
  get clientsStore(): OAuthRegisteredClientsStore {
    return {
      getClient: (id) => this.state.clients[id],
      registerClient: (client) => {
        const bad = client.redirect_uris.filter((u) => !redirectAllowed(String(u), this.opts.allowedRedirectHosts));
        if (bad.length) throw new InvalidClientMetadataError(`redirect_uri not allowed: ${bad.join(", ")}`);
        const full = client as OAuthClientInformationFull;
        this.state.clients[full.client_id] = full;
        this.save();
        return full;
      },
    };
  }

  // ── authorization: show login page ───────────────────────────
  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    this.prune();
    const requestId = token();
    this.pending.set(requestId, { client, params, createdAt: Date.now() });
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'");
    res.setHeader("X-Frame-Options", "DENY");
    res.type("html").send(loginPage(requestId, client, params.redirectUri));
  }

  /** Handle the login form POST. Returns where to redirect, or an error message to re-show. */
  login(requestId: string, password: string): { redirect: string } | { error: string; status: number } {
    this.prune();
    const p = this.pending.get(requestId);
    if (!p) return { error: "This sign-in link has expired. Go back to Claude and connect again.", status: 400 };
    if (this.lockedOut()) return { error: "Too many wrong passwords. Try again in 15 minutes.", status: 429 };
    if (!safeEqual(password, this.opts.password)) {
      this.failed.push(Date.now());
      return { error: "Wrong password.", status: 401 };
    }
    this.pending.delete(requestId);
    this.failed = [];
    const code = token();
    this.codes.set(code, { clientId: p.client.client_id, params: p.params, expiresAt: Date.now() + CODE_TTL_MS });
    const target = new URL(p.params.redirectUri);
    target.searchParams.set("code", code);
    if (p.params.state !== undefined) target.searchParams.set("state", p.params.state);
    return { redirect: target.href };
  }

  /** Re-render the login page after a failed attempt (same pending request). */
  loginPageFor(requestId: string, error: string): string | undefined {
    const p = this.pending.get(requestId);
    return p && loginPage(requestId, p.client, p.params.redirectUri, error);
  }

  private lockedOut() {
    const cutoff = Date.now() - LOCKOUT_MS;
    this.failed = this.failed.filter((t) => t > cutoff);
    return this.failed.length >= MAX_FAILED_LOGINS;
  }

  private prune() {
    const t = Date.now();
    for (const [k, v] of this.pending) if (t - v.createdAt > PENDING_TTL_MS) this.pending.delete(k);
    for (const [k, v] of this.codes) if (v.expiresAt < t) this.codes.delete(k);
  }

  // ── token endpoint ───────────────────────────────────────────
  private getCode(client: OAuthClientInformationFull, code: string): CodeRecord {
    const rec = this.codes.get(code);
    if (!rec || rec.expiresAt < Date.now() || rec.clientId !== client.client_id)
      throw new InvalidGrantError("Invalid or expired authorization code");
    return rec;
  }

  async challengeForAuthorizationCode(client: OAuthClientInformationFull, code: string): Promise<string> {
    return this.getCode(client, code).params.codeChallenge;
  }

  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    _verifier?: string,
    redirectUri?: string,
  ): Promise<OAuthTokens> {
    const rec = this.getCode(client, code);
    if (redirectUri && redirectUri !== rec.params.redirectUri) throw new InvalidGrantError("redirect_uri mismatch");
    this.codes.delete(code); // single use
    return this.issue(client.client_id, rec.params.scopes ?? [], rec.params.resource?.href);
  }

  async exchangeRefreshToken(client: OAuthClientInformationFull, refreshToken: string, scopes?: string[]): Promise<OAuthTokens> {
    const key = hash(refreshToken);
    const rec = this.state.refresh[key];
    if (!rec || rec.expiresAt < now() || rec.clientId !== client.client_id)
      throw new InvalidGrantError("Invalid or expired refresh token");
    delete this.state.refresh[key]; // rotate
    const granted = scopes?.length ? scopes.filter((s) => rec.scopes.includes(s)) : rec.scopes;
    return this.issue(client.client_id, granted, rec.resource);
  }

  private issue(clientId: string, scopes: string[], resource?: string): OAuthTokens {
    const access = token();
    const refresh = token();
    this.state.access[hash(access)] = { clientId, scopes, resource, expiresAt: now() + ACCESS_TTL_S };
    this.state.refresh[hash(refresh)] = { clientId, scopes, resource, expiresAt: now() + REFRESH_TTL_S };
    this.save();
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: ACCESS_TTL_S,
      refresh_token: refresh,
      scope: scopes.join(" ") || undefined,
    };
  }

  async verifyAccessToken(accessToken: string): Promise<AuthInfo> {
    const rec = this.state.access[hash(accessToken)];
    if (!rec || rec.expiresAt < now()) throw new InvalidTokenError("Invalid or expired token");
    return {
      token: accessToken,
      clientId: rec.clientId,
      scopes: rec.scopes,
      expiresAt: rec.expiresAt,
      resource: rec.resource ? new URL(rec.resource) : undefined,
    };
  }

  async revokeToken(client: OAuthClientInformationFull, req: { token: string }): Promise<void> {
    const key = hash(req.token);
    for (const m of [this.state.access, this.state.refresh]) if (m[key]?.clientId === client.client_id) delete m[key];
    this.save();
  }

  /** Sign out everywhere (used by the `--revoke-all` CLI flag). */
  revokeAll() {
    this.state = { clients: {}, access: {}, refresh: {} };
    this.save();
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function loginPage(requestId: string, client: OAuthClientInformationFull, redirectUri: string, error?: string): string {
  const app = client.client_name || "An app";
  const host = new URL(redirectUri).hostname;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect iCloud Mail</title>
<style>
  body{font-family:-apple-system,system-ui,sans-serif;background:#f5f5f7;margin:0;display:grid;place-items:center;min-height:100vh;color:#1d1d1f}
  main{background:#fff;padding:2rem;border-radius:16px;box-shadow:0 4px 24px #0001;max-width:22rem;width:calc(100% - 3rem)}
  h1{font-size:1.3rem;margin:0 0 .5rem} p{color:#555;line-height:1.4}
  input,button{width:100%;box-sizing:border-box;font-size:1rem;padding:.75rem;border-radius:10px}
  input{border:1px solid #ccc;margin:.5rem 0 1rem} button{border:0;background:#0071e3;color:#fff;font-weight:600}
  .err{color:#c00;font-weight:600} code{background:#f0f0f0;padding:0 .25rem;border-radius:4px}
</style></head><body><main>
<h1>✉️ Connect iCloud Mail</h1>
<p><b>${esc(app)}</b> (<code>${esc(host)}</code>) wants to read, send and organize your iCloud Mail.</p>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<form method="post" action="/login">
  <input type="hidden" name="request" value="${esc(requestId)}">
  <label for="pw">Connector password</label>
  <input id="pw" name="password" type="password" autocomplete="current-password" required autofocus>
  <button type="submit">Allow access</button>
</form>
<p style="font-size:.85rem">This is the <code>MCP_LOGIN_PASSWORD</code> you set on your server, not your Apple password.</p>
</main></body></html>`;
}

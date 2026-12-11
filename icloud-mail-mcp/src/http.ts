#!/usr/bin/env node
// Remote (HTTP) mode: lets Claude on iPhone, web and desktop reach this server through
// a tunnel such as Tailscale Funnel or Cloudflare Tunnel. Protected by OAuth.
import { homedir } from "node:os";
import { join } from "node:path";
import express from "express";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { loadConfig } from "./config.js";
import { ICloudMail } from "./mail.js";
import { createMcpServer, SERVER_INFO } from "./tools.js";
import { SingleUserAuthProvider } from "./auth.js";

export interface HttpConfig {
  publicUrl: URL;
  port: number;
  bind: string;
  loginPassword: string;
  stateFile: string;
  allowedRedirectHosts: string[];
}

export function loadHttpConfig(env: NodeJS.ProcessEnv = process.env): HttpConfig {
  const raw = env.MCP_PUBLIC_URL?.trim();
  if (!raw) throw new Error("Set MCP_PUBLIC_URL to your tunnel's https address, e.g. https://dell.example.ts.net");
  const publicUrl = new URL(raw.replace(/\/+$/, ""));
  const isLocal = publicUrl.hostname === "localhost" || publicUrl.hostname === "127.0.0.1";
  if (publicUrl.protocol !== "https:" && !isLocal) throw new Error("MCP_PUBLIC_URL must start with https://");
  const loginPassword = env.MCP_LOGIN_PASSWORD ?? "";
  if (loginPassword.length < 12)
    throw new Error("Set MCP_LOGIN_PASSWORD to a password of at least 12 characters (not your Apple password).");
  return {
    publicUrl,
    port: Number(env.MCP_PORT || 8787),
    bind: env.MCP_BIND || "127.0.0.1",
    loginPassword,
    stateFile: env.MCP_STATE_FILE || join(homedir(), ".icloud-mail-mcp", "auth-state.json"),
    allowedRedirectHosts: (env.MCP_ALLOWED_REDIRECT_HOSTS || "claude.ai,claude.com")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  };
}

export function createHttpApp(mail: ICloudMail, cfg: HttpConfig, provider: SingleUserAuthProvider) {
  const mcpUrl = new URL("/mcp", cfg.publicUrl);
  const app = createMcpExpressApp({
    host: cfg.bind,
    allowedHosts: [cfg.publicUrl.hostname, "localhost", "127.0.0.1"],
  });
  // Requests arrive from the tunnel on loopback; trust its X-Forwarded-For for rate limiting.
  app.set("trust proxy", "loopback");

  app.use(
    mcpAuthRouter({
      provider,
      issuerUrl: cfg.publicUrl,
      resourceServerUrl: mcpUrl,
      resourceName: "iCloud Mail",
      scopesSupported: ["mail"],
    }),
  );

  app.post("/login", express.urlencoded({ extended: false, limit: "4kb" }), (req, res) => {
    const requestId = String(req.body?.request ?? "");
    const result = provider.login(requestId, String(req.body?.password ?? ""));
    if ("redirect" in result) return res.redirect(302, result.redirect);
    const page = provider.loginPageFor(requestId, result.error);
    res.status(result.status);
    return page ? res.type("html").send(page) : res.type("text").send(result.error);
  });

  app.get("/health", (_req, res) => {
    res.json({ ok: true, name: SERVER_INFO.name, version: SERVER_INFO.version });
  });

  const auth = requireBearerAuth({
    verifier: provider,
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl),
  });

  // Stateless Streamable HTTP: a fresh server + transport per request.
  app.post("/mcp", auth, async (req, res) => {
    const server = createMcpServer(mail);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error("MCP request failed:", e);
      if (!res.headersSent)
        res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    }
  });
  const notAllowed = (_req: express.Request, res: express.Response) => {
    res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
  };
  app.get("/mcp", auth, notAllowed);
  app.delete("/mcp", auth, notAllowed);

  return app;
}

// ── entry point ────────────────────────────────────────────────
const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop()!);
if (isMain) {
  const httpCfg = loadHttpConfig();
  const provider = new SingleUserAuthProvider({
    password: httpCfg.loginPassword,
    stateFile: httpCfg.stateFile,
    allowedRedirectHosts: httpCfg.allowedRedirectHosts,
  });
  if (process.argv.includes("--revoke-all")) {
    provider.revokeAll();
    console.log("Signed out all connected apps. Reconnect from Claude to sign in again.");
    process.exit(0);
  }
  const config = loadConfig();
  const app = createHttpApp(new ICloudMail(config), httpCfg, provider);
  app.listen(httpCfg.port, httpCfg.bind, () => {
    console.log(`icloud-mail MCP (HTTP) for ${config.email}`);
    console.log(`  listening on  http://${httpCfg.bind}:${httpCfg.port}`);
    console.log(`  connector URL ${new URL("/mcp", httpCfg.publicUrl).href}`);
  });
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { redirectAllowed, safeEqual } from "../dist/auth.js";
import { loadHttpConfig } from "../dist/http.js";

const hosts = ["claude.ai", "claude.com"];
test("redirects: only https Claude hosts (plus localhost for dev)", () => {
  assert.ok(redirectAllowed("https://claude.ai/api/mcp/auth_callback", hosts));
  assert.ok(redirectAllowed("https://www.claude.com/cb", hosts));
  assert.ok(!redirectAllowed("http://claude.ai/cb", hosts), "http rejected");
  assert.ok(!redirectAllowed("https://claude.ai.evil.com/cb", hosts), "suffix trick rejected");
  assert.ok(!redirectAllowed("https://evilclaude.ai/cb", hosts), "lookalike rejected");
  assert.ok(!redirectAllowed("not a url", hosts));
  assert.ok(!redirectAllowed("http://localhost:3000/cb", hosts), "localhost not in list");
  assert.ok(redirectAllowed("http://localhost:3000/cb", ["localhost"]));
});

test("safeEqual compares exactly", () => {
  assert.ok(safeEqual("abc", "abc"));
  assert.ok(!safeEqual("abc", "abd"));
  assert.ok(!safeEqual("abc", "abcd"));
});

const env = { MCP_PUBLIC_URL: "https://dell.tail1.ts.net/", MCP_LOGIN_PASSWORD: "twelve-chars!" };
test("http config validation", () => {
  const c = loadHttpConfig(env);
  assert.equal(c.publicUrl.href, "https://dell.tail1.ts.net/");
  assert.equal(c.port, 8787);
  assert.equal(c.bind, "127.0.0.1", "binds to loopback by default");
  assert.deepEqual(c.allowedRedirectHosts, ["claude.ai", "claude.com"]);
  assert.throws(() => loadHttpConfig({ ...env, MCP_PUBLIC_URL: "" }), /MCP_PUBLIC_URL/);
  assert.throws(() => loadHttpConfig({ ...env, MCP_PUBLIC_URL: "http://dell.tail1.ts.net" }), /https/);
  assert.throws(() => loadHttpConfig({ ...env, MCP_LOGIN_PASSWORD: "short" }), /12 characters/);
});

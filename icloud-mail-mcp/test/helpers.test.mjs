import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSearchQuery, buildReplyHeaders, replySubject, htmlToText, truncate } from "../dist/helpers.js";
import { loadConfig } from "../dist/config.js";

test("empty search matches all", () => {
  assert.deepEqual(buildSearchQuery({}), { all: true });
});

test("search maps friendly criteria to IMAP keys", () => {
  const q = buildSearchQuery({ from: "ann", unread: true, flagged: false, since: "2026-01-02" });
  assert.equal(q.from, "ann");
  assert.equal(q.seen, false);
  assert.equal(q.flagged, false);
  assert.ok(q.since instanceof Date);
  assert.equal(q.all, undefined);
});

test("invalid dates are rejected", () => {
  assert.throws(() => buildSearchQuery({ before: "next tuesday" }), /Invalid date/);
});

test("reply subject adds Re: once", () => {
  assert.equal(replySubject("Hello"), "Re: Hello");
  assert.equal(replySubject("RE: Hello"), "RE: Hello");
  assert.equal(replySubject(undefined), "Re: ");
});

const me = "me@icloud.com";
const base = {
  myAddresses: [me],
  from: [{ address: "ann@x.com", name: "Ann" }],
  replyTo: [],
  to: [{ address: me }, { address: "bob@x.com" }],
  cc: [{ address: "cat@x.com" }, { address: "ann@x.com" }],
  messageId: "<m2@x>",
  references: "<m1@x>",
};

test("reply goes to sender only", () => {
  const h = buildReplyHeaders({ ...base, replyAll: false });
  assert.deepEqual(h.to.map((a) => a.address), ["ann@x.com"]);
  assert.deepEqual(h.cc, []);
  assert.equal(h.inReplyTo, "<m2@x>");
  assert.deepEqual(h.references, ["<m1@x>", "<m2@x>"]);
});

test("reply-all excludes me and duplicates", () => {
  const h = buildReplyHeaders({ ...base, replyAll: true });
  assert.deepEqual(h.to.map((a) => a.address), ["ann@x.com"]);
  assert.deepEqual(h.cc.map((a) => a.address), ["bob@x.com", "cat@x.com"]);
});

test("Reply-To header wins over From", () => {
  const h = buildReplyHeaders({ ...base, replyTo: [{ address: "list@x.com" }], replyAll: false });
  assert.deepEqual(h.to.map((a) => a.address), ["list@x.com"]);
});

test("replying to my own sent message goes to its recipients", () => {
  const h = buildReplyHeaders({ ...base, from: [{ address: "ME@icloud.com" }], replyAll: false });
  assert.deepEqual(h.to.map((a) => a.address), ["bob@x.com"]);
});

test("htmlToText strips tags and decodes entities", () => {
  assert.equal(htmlToText("<style>x{}</style><p>Hi &amp; bye</p><br>ok"), "Hi & bye\n\nok");
});

test("truncate marks cut text", () => {
  assert.match(truncate("abcdef", 3), /^abc\n…\[truncated, 3 more chars\]$/);
  assert.equal(truncate("abc", 3), "abc");
});

test("config requires credentials and strips password spaces", () => {
  assert.throws(() => loadConfig({}), /ICLOUD_EMAIL/);
  const c = loadConfig({ ICLOUD_EMAIL: me, ICLOUD_APP_PASSWORD: "abcd-efgh ijkl-mnop" });
  assert.equal(c.appPassword, "abcd-efghijkl-mnop");
  assert.equal(c.fromAddress, me);
  assert.equal(c.imap.host, "imap.mail.me.com");
  assert.equal(c.smtp.port, 587);
  assert.equal(c.saveSent, true);
});

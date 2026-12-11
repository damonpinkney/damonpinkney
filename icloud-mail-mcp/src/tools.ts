import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ICloudMail } from "./mail.js";

export const SERVER_INFO = { name: "icloud-mail", version: "0.2.0" };

/** Build an MCP server exposing the iCloud Mail tools. Shared by stdio and HTTP modes. */
export function createMcpServer(mail: ICloudMail): McpServer {
  const server = new McpServer(SERVER_INFO);

  const ok = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] });
  const fail = (err: unknown) => {
    const e = err as { message?: string; responseText?: string; authenticationFailed?: boolean };
    let text = e?.message ?? String(err);
    // imapflow reports "Command failed"; the server's own reason is far more useful.
    if (e?.responseText) text += `: ${e.responseText}`;
    if (e?.authenticationFailed) text += " (check ICLOUD_EMAIL and that ICLOUD_APP_PASSWORD is an app-specific password)";
    return { isError: true, content: [{ type: "text" as const, text: `Error: ${text}` }] };
  };
  const run = <A>(fn: (args: A) => Promise<unknown>) => async (args: A) => {
    try {
      return ok(await fn(args));
    } catch (e) {
      return fail(e);
    }
  };

  const mailbox = z.string().default("INBOX").describe('Mailbox path, e.g. "INBOX", "Sent Messages", "Archive"');
  const uid = z.number().int().positive().describe("Message UID (from list_messages / search_messages)");
  const uids = z.array(z.number().int().positive()).min(1).describe("Message UIDs");
  const emails = z.array(z.string().min(3)).describe('Addresses, e.g. "ann@example.com" or "Ann <ann@example.com>"');

  // ── Read ────────────────────────────────────────────────────────────────
  server.registerTool(
    "list_mailboxes",
    {
      title: "List mailboxes",
      description: "List all iCloud Mail mailboxes (folders) with message and unread counts.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    run(() => mail.listMailboxes()),
  );

  server.registerTool(
    "list_messages",
    {
      title: "List recent messages",
      description: "List the most recent messages in a mailbox, newest first.",
      inputSchema: {
        mailbox,
        limit: z.number().int().min(1).max(100).default(20),
        unreadOnly: z.boolean().default(false),
      },
      annotations: { readOnlyHint: true },
    },
    run(({ mailbox, limit, unreadOnly }) => mail.search(mailbox, unreadOnly ? { unread: true } : {}, limit)),
  );

  server.registerTool(
    "search_messages",
    {
      title: "Search messages",
      description:
        "Search a mailbox. All given criteria must match. Returns newest first with the total match count.",
      inputSchema: {
        mailbox,
        from: z.string().optional(),
        to: z.string().optional(),
        subject: z.string().optional(),
        body: z.string().optional().describe("Text in the message body"),
        text: z.string().optional().describe("Text anywhere in headers or body"),
        since: z.string().optional().describe("On or after this date (YYYY-MM-DD)"),
        before: z.string().optional().describe("Before this date (YYYY-MM-DD)"),
        unread: z.boolean().optional(),
        flagged: z.boolean().optional(),
        limit: z.number().int().min(1).max(100).default(20),
      },
      annotations: { readOnlyHint: true },
    },
    run(({ mailbox, limit, ...criteria }) => mail.search(mailbox, criteria, limit)),
  );

  server.registerTool(
    "read_message",
    {
      title: "Read message",
      description: "Read a message's headers, attachment list and plain-text body.",
      inputSchema: {
        mailbox,
        uid,
        maxChars: z.number().int().min(500).max(200000).default(20000).describe("Truncate the body after this many characters"),
        markRead: z.boolean().default(false).describe("Also mark the message as read"),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    run(({ mailbox, uid, maxChars, markRead }) => mail.read(mailbox, uid, maxChars, markRead)),
  );

  // ── Send ────────────────────────────────────────────────────────────────
  server.registerTool(
    "send_email",
    {
      title: "Send email",
      description: "Send a new email from the iCloud account. This sends immediately.",
      inputSchema: {
        to: emails.min(1),
        cc: emails.optional(),
        bcc: emails.optional(),
        subject: z.string(),
        body: z.string().describe("Plain-text body"),
        html: z.string().optional().describe("Optional HTML version of the body"),
      },
      annotations: { destructiveHint: false, openWorldHint: true },
    },
    run(({ body, ...rest }) => mail.send({ ...rest, text: body })),
  );

  server.registerTool(
    "reply_to_message",
    {
      title: "Reply to message",
      description:
        "Reply to a message, keeping it in the same thread and quoting the original. Sends immediately.",
      inputSchema: {
        mailbox,
        uid,
        body: z.string().describe("Your reply (plain text); the original is quoted below it"),
        replyAll: z.boolean().default(false),
        html: z.string().optional(),
      },
      annotations: { destructiveHint: false, openWorldHint: true },
    },
    run(({ mailbox, uid, body, replyAll, html }) => mail.reply(mailbox, uid, body, replyAll, html)),
  );

  // ── Organize ────────────────────────────────────────────────────────────
  server.registerTool(
    "mark_messages",
    {
      title: "Mark messages",
      description: "Mark messages read/unread and/or flagged/unflagged.",
      inputSchema: { mailbox, uids, read: z.boolean().optional(), flagged: z.boolean().optional() },
      annotations: { idempotentHint: true },
    },
    run(({ mailbox, uids, read, flagged }) => mail.setFlags(mailbox, uids, { read, flagged })),
  );

  server.registerTool(
    "move_messages",
    {
      title: "Move messages",
      description: "Move messages to another mailbox.",
      inputSchema: { mailbox, uids, destination: z.string().describe("Destination mailbox path") },
    },
    run(({ mailbox, uids, destination }) => mail.move(mailbox, uids, destination)),
  );

  server.registerTool(
    "archive_messages",
    {
      title: "Archive messages",
      description: "Move messages to the Archive mailbox.",
      inputSchema: { mailbox, uids },
    },
    run(({ mailbox, uids }) => mail.archive(mailbox, uids)),
  );

  server.registerTool(
    "trash_messages",
    {
      title: "Move messages to Trash",
      description: "Move messages to Deleted Messages (recoverable; does not permanently delete).",
      inputSchema: { mailbox, uids },
      annotations: { destructiveHint: true },
    },
    run(({ mailbox, uids }) => mail.trash(mailbox, uids)),
  );

  server.registerTool(
    "create_mailbox",
    {
      title: "Create mailbox",
      description: 'Create a new mailbox (folder). Use "/" for nesting, e.g. "Projects/DAW".',
      inputSchema: { path: z.string().min(1) },
    },
    run(({ path }) => mail.createMailbox(path)),
  );

  return server;
}

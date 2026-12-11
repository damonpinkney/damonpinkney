import { ImapFlow, type FetchMessageObject } from "imapflow";
import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { simpleParser, type AddressObject } from "mailparser";
import type { Config } from "./config.js";
import {
  buildReplyHeaders,
  buildSearchQuery,
  formatAddr,
  htmlToText,
  replySubject,
  truncate,
  type Addr,
  type SearchCriteria,
} from "./helpers.js";

export interface MessageSummary {
  uid: number;
  date?: string;
  from: string;
  to: string;
  subject: string;
  unread: boolean;
  flagged: boolean;
  size?: number;
}

export class ICloudMail {
  constructor(private cfg: Config) {}

  // A fresh IMAP connection per operation: slower than pooling, but it never goes stale
  // between tool calls, which matters for a server that may sit idle for hours.
  private async withClient<T>(fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    const client = new ImapFlow({
      host: this.cfg.imap.host,
      port: this.cfg.imap.port,
      secure: true,
      auth: { user: this.cfg.email, pass: this.cfg.appPassword },
      logger: false,
    });
    await client.connect();
    try {
      return await fn(client);
    } finally {
      await client.logout().catch(() => client.close());
    }
  }

  private async withMailbox<T>(mailbox: string, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
    return this.withClient(async (c) => {
      const lock = await c.getMailboxLock(mailbox);
      try {
        return await fn(c);
      } finally {
        lock.release();
      }
    });
  }

  /** Resolve a special-use mailbox (\Sent, \Trash, \Archive, \Junk, \Drafts) to its path. */
  private async specialUse(c: ImapFlow, use: string, fallback: string): Promise<string> {
    const boxes = await c.list();
    return boxes.find((b) => b.specialUse === use)?.path ?? fallback;
  }

  async listMailboxes() {
    return this.withClient(async (c) => {
      const boxes = await c.list({ statusQuery: { messages: true, unseen: true } });
      return boxes.map((b) => ({
        path: b.path,
        specialUse: b.specialUse || undefined,
        messages: b.status?.messages,
        unread: b.status?.unseen,
      }));
    });
  }

  async search(mailbox: string, criteria: SearchCriteria, limit: number): Promise<{ total: number; messages: MessageSummary[] }> {
    return this.withMailbox(mailbox, async (c) => {
      const uids = (await c.search(buildSearchQuery(criteria), { uid: true })) || [];
      const newest = uids.sort((a, b) => b - a).slice(0, limit);
      const messages: MessageSummary[] = [];
      if (newest.length) {
        for await (const m of c.fetch(newest, { envelope: true, flags: true, size: true }, { uid: true })) {
          messages.push(summarize(m));
        }
      }
      messages.sort((a, b) => b.uid - a.uid);
      return { total: uids.length, messages };
    });
  }

  async read(mailbox: string, uid: number, maxChars: number, markRead: boolean) {
    return this.withMailbox(mailbox, async (c) => {
      const msg = await c.fetchOne(String(uid), { source: true, flags: true }, { uid: true });
      if (!msg || !msg.source) throw new Error(`No message with UID ${uid} in "${mailbox}"`);
      const p = await simpleParser(msg.source);
      if (markRead) await c.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      const body = p.text?.trim() || (p.html ? htmlToText(p.html) : "");
      return {
        uid,
        mailbox,
        messageId: p.messageId,
        date: p.date?.toISOString(),
        from: addrText(p.from),
        to: addrText(p.to),
        cc: addrText(p.cc),
        replyTo: addrText(p.replyTo),
        subject: p.subject ?? "",
        flags: [...(msg.flags ?? [])],
        attachments: p.attachments.map((a) => ({ filename: a.filename, contentType: a.contentType, size: a.size })),
        body: truncate(body, maxChars),
      };
    });
  }

  async send(opts: {
    to: string[];
    cc?: string[];
    bcc?: string[];
    subject: string;
    text: string;
    html?: string;
    inReplyTo?: string;
    references?: string[];
  }) {
    const mail = {
      from: this.cfg.fromName ? { name: this.cfg.fromName, address: this.cfg.fromAddress } : this.cfg.fromAddress,
      to: opts.to,
      cc: opts.cc,
      bcc: opts.bcc,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
      inReplyTo: opts.inReplyTo,
      references: opts.references,
    };
    const transport = nodemailer.createTransport({
      host: this.cfg.smtp.host,
      port: this.cfg.smtp.port,
      secure: this.cfg.smtp.secure,
      requireTLS: !this.cfg.smtp.secure,
      auth: { user: this.cfg.email, pass: this.cfg.appPassword },
    });
    const info = await transport.sendMail(mail);

    let savedTo: string | undefined;
    if (this.cfg.saveSent) {
      // Build the raw message (without Bcc header leaking) and file it in Sent.
      const raw = await new MailComposer({ ...mail, bcc: undefined, messageId: info.messageId }).compile().build();
      savedTo = await this.withClient(async (c) => {
        const sent = await this.specialUse(c, "\\Sent", "Sent Messages");
        await c.append(sent, raw, ["\\Seen"]);
        return sent;
      }).catch(() => undefined);
    }
    return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected, savedTo };
  }

  async reply(mailbox: string, uid: number, text: string, replyAll: boolean, html?: string) {
    const original = await this.withMailbox(mailbox, async (c) => {
      const msg = await c.fetchOne(String(uid), { source: true }, { uid: true });
      if (!msg || !msg.source) throw new Error(`No message with UID ${uid} in "${mailbox}"`);
      return simpleParser(msg.source);
    });
    const h = buildReplyHeaders({
      myAddresses: [this.cfg.email, this.cfg.fromAddress],
      from: addrList(original.from),
      replyTo: addrList(original.replyTo),
      to: addrList(original.to),
      cc: addrList(original.cc),
      messageId: original.messageId,
      references: original.references,
      replyAll,
    });
    if (!h.to.length) throw new Error("Could not determine who to reply to.");

    const quotedFrom = addrText(original.from);
    const when = original.date?.toUTCString() ?? "";
    const quoted = (original.text ?? "").split("\n").map((l) => `> ${l}`).join("\n");
    const fullText = `${text}\n\nOn ${when}, ${quotedFrom} wrote:\n${quoted}`;

    const result = await this.send({
      to: h.to.map(formatAddr),
      cc: h.cc.map(formatAddr),
      subject: replySubject(original.subject),
      text: fullText,
      html,
      inReplyTo: h.inReplyTo,
      references: h.references,
    });
    if (result.accepted.length) {
      await this.withMailbox(mailbox, (c) => c.messageFlagsAdd(String(uid), ["\\Answered"], { uid: true })).catch(() => {});
    }
    return { ...result, to: h.to.map(formatAddr), cc: h.cc.map(formatAddr) };
  }

  async move(mailbox: string, uids: number[], destination: string) {
    return this.withMailbox(mailbox, async (c) => {
      const res = await c.messageMove(uids.join(","), destination, { uid: true });
      return { moved: res ? uids.length : 0, destination };
    });
  }

  async trash(mailbox: string, uids: number[]) {
    return this.withMailbox(mailbox, async (c) => {
      const dest = await this.specialUse(c, "\\Trash", "Deleted Messages");
      if (dest === mailbox) throw new Error("Messages are already in Trash; empty it from iCloud Mail to delete permanently.");
      const res = await c.messageMove(uids.join(","), dest, { uid: true });
      return { moved: res ? uids.length : 0, destination: dest };
    });
  }

  async archive(mailbox: string, uids: number[]) {
    return this.withMailbox(mailbox, async (c) => {
      const dest = await this.specialUse(c, "\\Archive", "Archive");
      const res = await c.messageMove(uids.join(","), dest, { uid: true });
      return { moved: res ? uids.length : 0, destination: dest };
    });
  }

  async setFlags(mailbox: string, uids: number[], changes: { read?: boolean; flagged?: boolean }) {
    return this.withMailbox(mailbox, async (c) => {
      const range = uids.join(",");
      const apply = async (flag: string, on: boolean | undefined) => {
        if (on === true) await c.messageFlagsAdd(range, [flag], { uid: true });
        if (on === false) await c.messageFlagsRemove(range, [flag], { uid: true });
      };
      await apply("\\Seen", changes.read);
      await apply("\\Flagged", changes.flagged);
      return { updated: uids.length, ...changes };
    });
  }

  async createMailbox(path: string) {
    return this.withClient(async (c) => {
      const res = await c.mailboxCreate(path);
      return { path: res.path, created: res.created };
    });
  }
}

function summarize(m: FetchMessageObject): MessageSummary {
  const e = m.envelope;
  return {
    uid: m.uid,
    date: e?.date ? new Date(e.date).toISOString() : undefined,
    from: (e?.from ?? []).map(formatAddr).join(", "),
    to: (e?.to ?? []).map(formatAddr).join(", "),
    subject: e?.subject ?? "",
    unread: !m.flags?.has("\\Seen"),
    flagged: !!m.flags?.has("\\Flagged"),
    size: m.size,
  };
}

function addrList(a: AddressObject | AddressObject[] | undefined): Addr[] {
  if (!a) return [];
  return (Array.isArray(a) ? a : [a]).flatMap((o) => o.value.map((v) => ({ name: v.name, address: v.address })));
}

function addrText(a: AddressObject | AddressObject[] | undefined): string {
  return addrList(a).map(formatAddr).join(", ");
}

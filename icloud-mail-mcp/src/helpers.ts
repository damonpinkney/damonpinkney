// Pure helpers with no network access, kept separate so they can be unit-tested.

export interface SearchCriteria {
  from?: string;
  to?: string;
  subject?: string;
  body?: string;
  text?: string;
  since?: string;
  before?: string;
  unread?: boolean;
  flagged?: boolean;
}

/** Translate friendly search criteria into an imapflow SearchObject. */
export function buildSearchQuery(c: SearchCriteria): Record<string, unknown> {
  const q: Record<string, unknown> = {};
  if (c.from) q.from = c.from;
  if (c.to) q.to = c.to;
  if (c.subject) q.subject = c.subject;
  if (c.body) q.body = c.body;
  if (c.text) q.text = c.text;
  if (c.since) q.since = parseDate(c.since, "since");
  if (c.before) q.before = parseDate(c.before, "before");
  if (c.unread === true) q.seen = false;
  if (c.unread === false) q.seen = true;
  if (c.flagged !== undefined) q.flagged = c.flagged;
  if (Object.keys(q).length === 0) q.all = true;
  return q;
}

function parseDate(value: string, field: string): Date {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date for "${field}": ${value} (use YYYY-MM-DD)`);
  return d;
}

export function replySubject(subject: string | undefined): string {
  const s = (subject ?? "").trim();
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

export interface Addr {
  name?: string;
  address?: string;
}

export interface ReplyInput {
  myAddresses: string[];
  from: Addr[];
  replyTo: Addr[];
  to: Addr[];
  cc: Addr[];
  messageId?: string;
  references?: string | string[];
  replyAll: boolean;
}

/** Work out recipients and threading headers for a reply. */
export function buildReplyHeaders(r: ReplyInput) {
  const mine = new Set(r.myAddresses.map((a) => a.toLowerCase()));
  const notMe = (a: Addr) => !!a.address && !mine.has(a.address.toLowerCase());
  const dedupe = (list: Addr[], seen: Set<string>) =>
    list.filter((a) => {
      const k = a.address!.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

  const primary = r.replyTo.length ? r.replyTo : r.from;
  // If I sent the original, a reply goes back to its original recipients.
  const sentByMe = primary.length > 0 && primary.every((a) => !notMe(a));
  const seen = new Set<string>();
  const to = dedupe((sentByMe ? r.to : primary).filter(notMe), seen);
  const cc = r.replyAll ? dedupe([...(sentByMe ? [] : r.to), ...r.cc].filter(notMe), seen) : [];

  const refs = Array.isArray(r.references) ? r.references : r.references ? r.references.split(/\s+/) : [];
  if (r.messageId && !refs.includes(r.messageId)) refs.push(r.messageId);

  return { to, cc, inReplyTo: r.messageId, references: refs.filter(Boolean) };
}

export function formatAddr(a: Addr): string {
  return a.name ? `${a.name} <${a.address}>` : (a.address ?? "");
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n…[truncated, ${text.length - max} more chars]` : text;
}

/** Crude HTML → text fallback for messages without a text/plain part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

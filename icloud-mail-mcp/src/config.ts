export interface Config {
  email: string;
  appPassword: string;
  /** Address to send from (an iCloud alias or custom-domain address). Defaults to `email`. */
  fromAddress: string;
  fromName?: string;
  /** Append a copy of sent mail to the Sent mailbox over IMAP. */
  saveSent: boolean;
  imap: { host: string; port: number };
  /** secure=true: implicit TLS (port 465). false: STARTTLS, required. */
  smtp: { host: string; port: number; secure: boolean };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const email = env.ICLOUD_EMAIL?.trim();
  // iCloud app-specific passwords are shown as xxxx-xxxx-xxxx-xxxx; tolerate stray spaces.
  const appPassword = env.ICLOUD_APP_PASSWORD?.replace(/\s+/g, "");
  if (!email || !appPassword) {
    throw new Error(
      "Missing credentials: set ICLOUD_EMAIL and ICLOUD_APP_PASSWORD " +
        "(create an app-specific password at https://account.apple.com → Sign-In and Security).",
    );
  }
  const smtpPort = Number(env.ICLOUD_SMTP_PORT || 587);
  return {
    email,
    appPassword,
    fromAddress: env.ICLOUD_FROM?.trim() || email,
    fromName: env.ICLOUD_FROM_NAME?.trim() || undefined,
    saveSent: /^(1|true|yes)$/i.test(env.ICLOUD_SAVE_SENT ?? "true"),
    imap: { host: env.ICLOUD_IMAP_HOST || "imap.mail.me.com", port: Number(env.ICLOUD_IMAP_PORT || 993) },
    smtp: { host: env.ICLOUD_SMTP_HOST || "smtp.mail.me.com", port: smtpPort, secure: smtpPort === 465 },
  };
}

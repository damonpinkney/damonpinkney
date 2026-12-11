# iCloud Mail MCP connector

An [MCP](https://modelcontextprotocol.io) server that lets Claude read, search, send, reply to and organize your **iCloud Mail**, written in TypeScript. It talks to Apple's standard mail servers, so it needs no Apple API keys, only an app-specific password.

```
 ┌──────────────┐  MCP (stdio)  ┌───────────────────┐  IMAP :993 (TLS)  ┌──────────────────┐
 │ Claude       │ ────────────▶ │ icloud-mail-mcp   │ ────────────────▶ │ imap.mail.me.com │  read · search · organize
 │ Desktop      │ ◀──────────── │ (on your computer)│  SMTP :587 (TLS)  ├──────────────────┤
 └──────────────┘   JSON tools  └───────────────────┘ ────────────────▶ │ smtp.mail.me.com │  send · reply
                                                                       └──────────────────┘
```

**IMAP is for the mailbox, SMTP is for the mailman.** IMAP reads and files the mail that's already in your box, and SMTP carries new mail out.

## 1. Get an app-specific password (once)

1. Go to **account.apple.com** and sign in.
2. Open **Sign-In and Security** → **App-Specific Passwords** → **+**.
3. Name it `Claude Mail` and copy the `xxxx-xxxx-xxxx-xxxx` password.

Two-factor authentication must be on. Your normal Apple Account password **will not work**. To cut off access later, revoke the password on the same page.

## 2. Install in Claude Desktop

### Option A: one-click bundle (recommended)

1. Build the bundle, or use a copy of `icloud-mail.mcpb` you already have:
   ```bash
   npm install
   npm run build
   npm prune --omit=dev && npx -y @anthropic-ai/mcpb pack . icloud-mail.mcpb && npm install
   ```
2. Double-click `icloud-mail.mcpb`, or drag it into **Claude Desktop → Settings → Extensions**.
3. Fill in your iCloud email and the app-specific password. The password is stored in your OS keychain.

### Option B: manual config

Run `npm install && npm run build`, then add this to `claude_desktop_config.json` (**Settings → Developer → Edit Config**):

```json
{
  "mcpServers": {
    "icloud-mail": {
      "command": "node",
      "args": ["/ABSOLUTE/PATH/TO/icloud-mail-mcp/dist/index.js"],
      "env": {
        "ICLOUD_EMAIL": "you@icloud.com",
        "ICLOUD_APP_PASSWORD": "xxxx-xxxx-xxxx-xxxx"
      }
    }
  }
}
```

Restart Claude Desktop. The tools then show up in the tools (🔨) menu.

## 3. Use it on iPhone (and claude.ai) via your Dell

The Claude iPhone app can't run local connectors. It uses **remote** connectors, which Anthropic's cloud calls over HTTPS. So the Dell runs the connector in web mode, and a tunnel gives it a public `https://` address:

```
 iPhone Claude ─┐                          ┌──────────── your Dell (always on) ────────────┐
 claude.ai web ─┼─▶ Anthropic ──HTTPS──▶  │ Tailscale Funnel ─▶ 127.0.0.1:8787 (dist/http.js) │──▶ iCloud
 Desktop       ─┘    cloud                 └───────────────────────────────────────────────┘
                                   🔒 first connect shows a login page → your MCP_LOGIN_PASSWORD
```

Remember it as **Run → Tunnel → Connect**.

Requires Node.js 20.6+ (for `--env-file`).

### Run (on the Dell, once)
1. Install **Node.js 22 LTS** from nodejs.org and **Git**.
2. Get the code and build it:
   ```powershell
   git clone -b claude/trusting-hypatia-q2a8nb https://github.com/damonpinkney/damonpinkney.git
   cd damonpinkney\icloud-mail-mcp
   npm install
   npm run build
   copy .env.example .env
   notepad .env
   ```
3. In `.env`, fill in `ICLOUD_EMAIL`, `ICLOUD_APP_PASSWORD` and a new **`MCP_LOGIN_PASSWORD`** (12+ characters, different from your Apple password). You'll fill in `MCP_PUBLIC_URL` in the next step.

### Tunnel (Tailscale Funnel, free, with an address that never changes)
1. Install **Tailscale** for Windows and sign in.
2. In PowerShell, run `tailscale funnel --bg 8787`. The first time, it asks you to enable Funnel in your browser.
3. It prints an address like `https://dell.tail1234.ts.net`. Put it in `.env` as `MCP_PUBLIC_URL`.
4. Start the connector with `windows\start-remote.cmd`. Check that `https://dell.tail1234.ts.net/health` shows `"ok":true`.
5. To start it automatically when you sign in, run `powershell -ExecutionPolicy Bypass -File windows\install-autostart.ps1`.
6. To stop the Dell sleeping, go to **Settings → System → Power → Screen and sleep → "When plugged in, put my device to sleep after" → Never**.

(If you'd rather use a **named Cloudflare Tunnel**, which needs your own domain, point it at `http://127.0.0.1:8787` and use its URL instead. Avoid *quick* tunnels: their address changes on every restart.)

### Connect (on claude.ai, once)
1. On a computer, go to **claude.ai → Settings → Connectors → Add custom connector**.
2. Name it `iCloud Mail` and use the URL `https://dell.tail1234.ts.net/mcp` (note the **/mcp**).
3. A "Connect iCloud Mail" page opens. Enter your `MCP_LOGIN_PASSWORD`.
4. Open the Claude iPhone app. The connector is already there, under the tools/connectors menu in a chat.

**Security built in:** only someone with `MCP_LOGIN_PASSWORD` can connect. Sign-in codes can only be sent back to Claude's own web addresses, 5 wrong passwords cause a 15-minute lockout, tokens are stored hashed and expire (1 hour access, 30 days refresh), and the server only listens on `127.0.0.1`, so nothing on your Wi-Fi can reach it directly. **To sign out every device,** run `npm run revoke-all`, then restart the connector.

## 4. Tools

Memory hook: **L-S-R · S-R · M-M-A-T-C**, which stands for **Look, Send, Move**.

| Group | Tool | What it does |
|---|---|---|
| 👀 **Look** | `list_mailboxes` | Folders, with total and unread counts |
| | `list_messages` | Newest messages in a folder (optionally unread only) |
| | `search_messages` | Filter by from / to / subject / body / text / since / before / unread / flagged |
| | `read_message` | Headers, attachment list and plain-text body (by **UID**) |
| ✉️ **Send** | `send_email` | New email: to, cc, bcc, subject, text, optional HTML |
| | `reply_to_message` | Reply or reply-all, threaded, with the original quoted |
| 🗂 **Move** | `mark_messages` | Read/unread, flagged/unflagged |
| | `move_messages` | Move to any folder |
| | `archive_messages` | Move to Archive |
| | `trash_messages` | Move to Deleted Messages (recoverable) |
| | `create_mailbox` | New folder; use `/` to nest it, e.g. `Projects/DAW` |

**UIDs**: every message has a UID (unique ID) number within its folder. The *Look* tools give you UIDs, and the *Send* and *Move* tools take them. A message gets a new UID when it moves to another folder.

Things to try in Claude:
- "What unread mail do I have from this week?"
- "Find the email about the studio booking and reply that Friday works."
- "Archive every newsletter in my inbox from before November."

## 5. Settings

| Env var | Default | Purpose |
|---|---|---|
| `ICLOUD_EMAIL` | (required) | Sign-in address |
| `ICLOUD_APP_PASSWORD` | (required) | App-specific password |
| `ICLOUD_FROM` | `ICLOUD_EMAIL` | Send from an alias or custom domain |
| `ICLOUD_FROM_NAME` | (none) | Display name for recipients |
| `ICLOUD_SAVE_SENT` | `true` | Put a copy of sent mail in **Sent Messages**. Set this to `false` if you see duplicates |
| `MCP_PUBLIC_URL` | (web mode) | Tunnel's https address |
| `MCP_LOGIN_PASSWORD` | (web mode) | Password for the Connect page |
| `MCP_PORT` | `8787` | Local port |
| `MCP_STATE_FILE` | `~/.icloud-mail-mcp/auth-state.json` | Connected-app records (token hashes only) |

## Safety notes

- Your password stays on your computer and goes only to Apple's servers, over TLS.
- `send_email` and `reply_to_message` send **immediately**. Claude Desktop asks before running a tool unless you've set it to always allow, so keep approval on for these two.
- Nothing is permanently deleted. "Trash" moves mail to Deleted Messages.

## Development

```bash
npm install
npm test          # builds, then runs unit tests (search mapping, reply recipients/threading, config)
```

The web mode's OAuth flow (discovery, registration, login page, PKCE, refresh rotation, lockout, restart survival) is tested end to end with the MCP SDK's own OAuth client.

The server was also tested end to end against a local [GreenMail](https://greenmail-mail-test.github.io/greenmail/) IMAP/SMTP server: send, search, read, reply-all with threading headers, save to Sent, flags, archive, move, trash, plus the packed `.mcpb` bundle running on its own.

Layout: `src/config.ts` (env), `src/helpers.ts` (pure logic), `src/mail.ts` (IMAP/SMTP client), `src/tools.ts` (MCP tool definitions), `src/index.ts` (Desktop/stdio mode), `src/http.ts` + `src/auth.ts` (web mode + OAuth), `windows/` (Dell scripts), `manifest.json` (Claude Desktop bundle).

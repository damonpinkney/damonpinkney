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

## 3. Tools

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

## Settings

| Env var | Default | Purpose |
|---|---|---|
| `ICLOUD_EMAIL` | (required) | Sign-in address |
| `ICLOUD_APP_PASSWORD` | (required) | App-specific password |
| `ICLOUD_FROM` | `ICLOUD_EMAIL` | Send from an alias or custom domain |
| `ICLOUD_FROM_NAME` | (none) | Display name for recipients |
| `ICLOUD_SAVE_SENT` | `true` | Put a copy of sent mail in **Sent Messages**. Set this to `false` if you see duplicates |

## Safety notes

- Your password stays on your computer and goes only to Apple's servers, over TLS.
- `send_email` and `reply_to_message` send **immediately**. Claude Desktop asks before running a tool unless you've set it to always allow, so keep approval on for these two.
- Nothing is permanently deleted. "Trash" moves mail to Deleted Messages.

## Development

```bash
npm install
npm test          # builds, then runs unit tests (search mapping, reply recipients/threading, config)
```

The server was also tested end to end against a local [GreenMail](https://greenmail-mail-test.github.io/greenmail/) IMAP/SMTP server: send, search, read, reply-all with threading headers, save to Sent, flags, archive, move, trash, plus the packed `.mcpb` bundle running on its own.

Layout: `src/config.ts` (env), `src/helpers.ts` (pure logic), `src/mail.ts` (IMAP/SMTP client), `src/index.ts` (MCP tool definitions), `manifest.json` (Claude Desktop bundle).

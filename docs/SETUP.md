# Setup

How I set this up, from a Windows PC to a Redmi Note 13 Pro. Other Android phones should be similar. It takes a while, and parts of it are done by hand.

## Change these first

| What | Where |
| --- | --- |
| `100.64.0.10`, `my-phone.example.ts.net` | Your phone's Tailscale address and name, in `scripts/windows/`. On the phone, set `TOAD_HOSTS` and `TOAD_ALLOWED_HOSTS` in `.env`. |
| `CONFIGURE_..._CREDENTIAL` | Your own n8n credentials. Pick them in each workflow after importing. |
| `CONFIGURE_SPREADSHEET_ID` | Your budget spreadsheet, or leave out workflows 01 to 06. |
| `CHANGE_ME_BRIDGE_SECRET` | The `BRIDGE_SHARED_SECRET` from your `.env`. |
| `Asia/Karachi`, `PKR` | Your time zone and currency, in the workflows and `scripts/phone/`. |

The speech models for calls are not included. `scripts/phone/toad-voice/engine.js` lists the files it expects in `toad-voice/models/`.

## One-Time Phone Checklist (HyperOS & Termux)

Complete these on the Redmi Note 13 Pro so Android does not kill background processes:

1. **Battery Optimization:** Set **Termux**, **Termux:Boot**, and **Tailscale** to **Unrestricted** (*Settings → Apps → Manage apps → [App] → Battery saver → No restrictions*).
2. **Background Autostart:** Enable **Autostart** for **Termux**, **Termux:Boot**, and **Tailscale** (*Settings → Apps → Permissions → Background autostart*).
3. **Disable Child Process Restrictions:** Enable **Developer options** and turn ON **Disable child process restrictions** (prevents Android 12+ Phantom Process Killer from terminating `proot-distro` / Node / `agy`).
4. **Lock in Recents:** Open Termux and Tailscale, open the Recents switcher, long-press each card, and tap the **Lock** icon.
5. **Termux:Boot:** Install **Termux:Boot** (from F-Droid / GitHub, matching Termux's signature) and open it once so Android registers its boot receiver.
6. **6-Line Termux `sshd` Setup:** Open Termux on the phone and run:
   ```sh
   pkg update -y && pkg upgrade -y
   pkg install -y openssh
   passwd
   whoami
   sshd
   pgrep -a sshd
   ```
   Note the output of `whoami` (e.g., `u0_a312`) for the Windows SSH setup script.

---

## Windows Setup & Deployment

Run these from PowerShell in the repo root:

```powershell
# 1. Verify Tailscale & TCP 8022 reachability
.\scripts\windows\connect-tailscale.ps1

# 2. Configure passwordless SSH (`termux-n8n` alias)
.\scripts\windows\setup-ssh.ps1 -TermuxUser <u0_aXXX>

# 3. Deploy scripts & workflows (first-time bootstrap + Ubuntu install)
.\scripts\windows\deploy-to-phone.ps1 -RunBootstrap -RunUbuntuInstall

# 4. Open SSH tunnel to access n8n UI at http://localhost:5678
.\scripts\windows\open-n8n-tunnel.ps1
```

---

## Credential Setup Checklists

Open `.\scripts\windows\open-n8n-tunnel.ps1` and browse to `http://localhost:5678` before configuring OAuth credentials.

### A. Personal Microsoft Outlook (Entra ID App)
- [ ] Register a new app in [Microsoft Entra ID](https://entra.microsoft.com/) (*App registrations → New registration*).
- [ ] Supported account types: **Personal Microsoft accounts only** (or Accounts in any organizational directory and personal Microsoft accounts).
- [ ] Redirect URI (Web): `http://localhost:5678/rest/oauth2-credential/callback`.
- [ ] Create a **Client secret** under *Certificates & secrets* and copy the **Value** (not Secret ID).
- [ ] Add Microsoft Graph delegated permissions: `Mail.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`, `offline_access`.
- [ ] Create an **Outlook / Microsoft OAuth2 API** credential in n8n and complete the OAuth consent flow through the SSH tunnel.

### B. Google Sheets OAuth2
- [ ] Create/select a project in [Google Cloud Console](https://console.cloud.google.com/).
- [ ] Enable **Google Sheets API** (and **Google Drive API** if listing sheets).
- [ ] Configure **OAuth consent screen** (External, add your Google account as a Test User while in Testing mode).
- [ ] Create **OAuth 2.0 Client ID** (Web application) with Authorized redirect URI:
  `http://localhost:5678/rest/oauth2-credential/callback`
- [ ] Paste Client ID & Client Secret into n8n's **Google Sheets OAuth2 API** credential and sign in via the SSH tunnel.

### C. Discord Bot Application (`discord-bridge`)
- [ ] Create an application in the [Discord Developer Portal](https://discord.com/developers/applications) → **Bot** tab.
- [ ] Enable **Message Content Intent** under *Privileged Gateway Intents*.
- [ ] Copy the **Bot Token**.
- [ ] Invite the bot to your server (*OAuth2 → URL Generator*: scope `bot`, permissions: `View Channels`, `Send Messages`, `Read Message History`, `Add Reactions`).
- [ ] Enable **Developer Mode** in Discord (*User Settings → Advanced*) and copy:
  - **Channel ID** (right-click target channel → Copy Channel ID)
  - **User ID** (right-click your profile → Copy User ID, for allowlisting)
- [ ] Set `DISCORD_BOT_TOKEN`, `DISCORD_CHANNEL_ID`, and `DISCORD_ALLOWED_USER_ID` in the phone's `discord-bridge` environment/config.

### D. Antigravity CLI (`agy`) & Google AI Studio Fallback
- [ ] SSH into the phone and enter Ubuntu:
  ```sh
  ssh termux-n8n
  proot-distro login ubuntu
  ```
- [ ] Authenticate `agy`:
  ```sh
  agy login --no-browser
  ```
  Follow the printed URL on your Windows browser and paste the authorization code back into the terminal.
- [ ] Verify with `agy --version` and a quick test prompt.
- [ ] **Fallback:** Generate a Google AI Studio API key at [aistudio.google.com](https://aistudio.google.com/) and store it as `GEMINI_API_KEY` (or an n8n Gemini credential) in case `agy` quota or session needs a backup.

---

## Reusability Guide for Adding New Workflows

Design new automations by composing the shared building blocks instead of duplicating auth or bot plumbing:

1. **Shared n8n Credentials:** Reference the existing named Outlook, Google Sheets, and AI credentials in n8n so token refresh and secrets stay centralized.
2. **Reusable AI Runner (`00-reusable-ai-runner.json`):** Call `00-reusable-ai-runner.json` via n8n's **Execute Sub-workflow** node whenever a workflow needs `agy` / LLM reasoning, structured JSON output, or fallback handling.
3. **Reusable `discord-bridge` Local API:** Have n8n workflows send notifications, approval prompts, or status updates to the local `discord-bridge` HTTP endpoint (`127.0.0.1` inside Ubuntu) rather than creating separate Discord webhooks or bots per workflow.
4. **Deploy Updates:** Drop new `*.json` files into `workflows/` on Windows and run:
   ```powershell
   .\scripts\windows\deploy-to-phone.ps1
   ```

---

## Day-to-Day Ops Commands

```sh
# Connect from Windows
ssh termux-n8n

# Enter Ubuntu environment
proot-distro login ubuntu

# Check PM2 processes (n8n, discord-bridge)
pm2 status

# Tail live logs
pm2 logs --lines 100
pm2 logs n8n
pm2 logs discord-bridge

# Restart services
pm2 restart all

# Backup n8n data & workflows (inside Ubuntu)
tar -czf /root/n8n-backup-$(date +%Y%m%d).tar.gz /root/.n8n /root/n8n-server
```

## Backup Key & Recovery

The encrypted backups (`n8n-backup-*.tar.gz.enc`) open only with the `N8N_ENCRYPTION_KEY` that was in `.env` when they were made. The copy of the key inside the backup is itself encrypted, so **keep a copy off the phone**. Without it, losing the phone means losing every backup.

- [ ] **Copy the key to your clipboard** (it is not shown on screen), then paste it into your password manager:

```powershell
((ssh termux-n8n "proot-distro login ubuntu -- grep '^N8N_ENCRYPTION_KEY=' /root/n8n-server/.env") -replace '^N8N_ENCRYPTION_KEY=', '').Trim() | Set-Clipboard
```

- [ ] **Prove the saved copy works.** Download a backup from Google Drive, then run this in Git Bash and paste the key **from your password manager** when asked. It should list the files and write nothing to disk:

```sh
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -in n8n-backup-YYYYMMDD-HHMMSS.tar.gz.enc | tar -tzf -
```

To restore, run the same command with `tar -xzf -` in an empty folder. It holds `.env`, `database.sqlite`, `state.db`, `ecosystem.config.js` and `workflows/`. If you ever change the key, save the new one and keep the old one for older backups.

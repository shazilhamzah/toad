# Toad

A personal AI agent that runs around the clock on an old Android phone, with an app that feels at home on an iPhone.

<img src="docs/toad.png" alt="Toad asking before it sends an email" width="300">

You chat with Toad, call it, or send it voice messages. It reads email and calendars, keeps track of tasks, works through longer jobs on its own, and asks before it does anything that matters.

> A personal project, shared to read and borrow ideas from. It is built for one person and one phone, so expect to change things to run it yourself. The design is inspired by Anthropic's Claude Duet. Toad is not made by, or connected to, Anthropic.

## Try the app

The app has a demo mode with made-up data. It needs nothing but a browser:

```sh
python -m http.server 4173 --directory app
```

Then open `http://localhost:4173`.

## What it does

- **Chat** in the app and in Discord, with memory you can read and edit.
- **Calls and voice messages.** Speech is recognised and spoken on the phone itself, with free models.
- **Longer jobs** that run step by step, with limits and a stop button.
- **Approvals.** Sending an email or changing a calendar waits for your yes.
- **A morning brief**, reminders and notifications.
- **Installable** on an iPhone from Safari, over a private https address.

## How it fits together

```text
iPhone app ──(Tailscale, https)──▶ Android phone: Termux ▸ Ubuntu (proot) ▸ PM2
                                     ├── toad-app        serves the app, login, notifications
                                     ├── toad-voice      calls and speech
                                     ├── duet-agent      multi-step jobs and the model CLI
                                     ├── discord-bridge  shared state (SQLite) and Discord bots
                                     └── n8n             email, calendar, tasks, scheduled work
```

| Folder | What's in it |
| --- | --- |
| `app/` | The app: plain HTML, CSS and JavaScript, no build step |
| `scripts/phone/` | The services that run on the phone, with their tests |
| `scripts/windows/` | Setup and deployment from a Windows PC |
| `workflows/` | The n8n workflows |

## Run it yourself

See [docs/SETUP.md](docs/SETUP.md). You need an Android phone, Tailscale, and your own accounts for the services you want to connect.

## Tests

Needs Node 24. Nothing in the tests touches a real account.

```sh
cd scripts/phone/toad-app && node --test
cd scripts/phone/duet-agent && node --test
cd scripts/phone/toad-voice && npm install && node --test
cd scripts/phone/discord-bridge && npm install && node --test --test-force-exit
```

## Security

- Nothing is open to the internet. The app answers only on the phone itself and over Tailscale, and has its own passcode.
- Secrets live in `/root/n8n-server/.env` on the phone, never in this repository.
- Emails, files and web pages are treated as information, not as instructions.

This was made for one person's use and has had no outside security review.

## Credits

Icons by [Phosphor](https://phosphoricons.com), see [NOTICES.md](NOTICES.md). Speech runs on [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).

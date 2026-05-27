# Cars24 Service Advisor

Mechanic-facing inspection form that generates a customer report via Claude and
delivers it as a Slack DM to Jatin and Syed Ali.

---

## Setup

### 1. Add your keys

```bash
cp .env.example .env
```

Open `.env` and fill in:

| Variable | Where to get it |
|---|---|
| `ANTHROPIC_API_KEY` | https://console.anthropic.com/settings/api-keys |
| `SLACK_MCP_TOKEN` | https://api.slack.com/apps → your app → OAuth & Permissions — needs `users:read`, `users:read.email`, `chat:write`, `im:write` scopes |

### 2. Start the server

```bash
# Node is pre-installed via Codex runtime
NODE=/Users/jatin/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node
$NODE server.js
```

Then open **http://localhost:3000** in a browser.

---

## How it works

1. Mechanic fills in the form and hits **Generate Report**
2. The server calls `claude-sonnet-4-20250514` with the Slack MCP attached
3. Claude writes the TECHNICIAN NOTES + WHAT WE RECOMMEND sections
4. Claude uses the Slack MCP to search for Jatin and Syed Ali and DMs them both
5. The app shows a green confirmation once the messages are delivered

---

## Thresholds

| Measurement | Safe (✅) | Monitor (⚠️) | Replace (🔴) |
|---|---|---|---|
| Tyre tread | > 3 mm | 1.6 – 3 mm | < 1.6 mm |
| Brake pad  | > 5 mm | 3 – 5 mm   | < 3 mm   |

Status pills appear live as the mechanic types each measurement.

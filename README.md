# TDS Data Analyst Telegram Bot

An LLM agent (Claude, with web search) that answers data-analysis questions
sent over Telegram and replies with a single JSON object, as required by the
grading spec.

## Architecture

```
Telegram user -> Telegram webhook -> Vercel serverless function (/api/webhook)
                                          |
                                          v
                                   Claude API (web search enabled)
                                          |
                                          v
                              answer JSON + run log (public GitHub Gist)
```

Run logs are appended as JSONL to a public GitHub Gist. The gist's
"latest raw" URL (`https://gist.githubusercontent.com/<user>/<gist_id>/raw/run.jsonl`)
is what gets returned as `log_url` — it always serves the newest revision.

## One-time setup (no local dev tools needed)

### 1. Create the repo on GitHub (web UI)
- Create a new **public** repo, e.g. `tds-data-analyst-bot`.
- Use the "Add file -> Create new file" button in the GitHub web UI to add
  each file in this project (`package.json`, `vercel.json`, `README.md`,
  `api/webhook.js`, `api/setwebhook.js`, `lib/agent.js`, `lib/log.js`) with
  the exact paths/content shown here.

### 2. Create the Telegram bot
- Message **@BotFather** on Telegram.
- `/newbot`, follow prompts, choose a username ending in `bot`.
- Save the **bot token** it gives you.

### 3. Create the public Gist for logging
- Go to https://gist.github.com, create a **public** gist with one file
  named `run.jsonl` and any placeholder line, e.g. `{"init": true}`.
- Save the gist. Note:
  - `LOG_GIST_ID` — the id in the gist's URL
    (`https://gist.github.com/<user>/<GIST_ID>`)
  - `LOG_GIST_USER` — your GitHub username
- Create a GitHub **Personal Access Token** (Settings -> Developer settings
  -> Personal access tokens -> Fine-grained or classic) with `gist` scope.
  Save it as `LOG_GITHUB_TOKEN`.

### 4. Get an Anthropic API key
- https://console.anthropic.com -> API Keys -> create one.
- Save as `ANTHROPIC_API_KEY`.

### 5. Deploy to Vercel (web UI, no CLI)
- Go to https://vercel.com, "Add New Project", import your GitHub repo.
- Vercel auto-detects it as a Node project (no build step needed since
  `/api/*.js` files are plain serverless functions).
- Before deploying, add Environment Variables in the Vercel project
  settings ("Environment Variables" tab):
  - `TELEGRAM_BOT_TOKEN`
  - `ANTHROPIC_API_KEY`
  - `LOG_GIST_ID`
  - `LOG_GIST_USER`
  - `LOG_GITHUB_TOKEN`
- Click Deploy.

> Note: `vercel.json` requests `maxDuration: 60` seconds for the webhook
> function, which requires a **Vercel Pro** plan. On the free Hobby plan,
> functions are capped at 10 seconds, which may be too short for
> web-search-heavy questions. If you're on Hobby, either upgrade, or reduce
> agent latency (skip web search for embedded-data questions, cap tool
> calls, use a faster model).

### 6. Register the Telegram webhook
- After deploy, visit once in your browser:
  `https://<your-vercel-app>.vercel.app/api/setwebhook`
- You should see JSON confirming `"ok": true` from Telegram. This tells
  Telegram to POST all incoming messages to `/api/webhook` on your deployment.

### 7. Test it
- Message your bot on Telegram with a data-analysis question.
- It should reply with exactly one JSON object like:
  `{"answer": {...}, "log_url": "https://gist.githubusercontent.com/..."}`
- Check the log by running:
  `wget -qO- https://gist.githubusercontent.com/<user>/<gist_id>/raw/run.jsonl`

### 8. Test against the official grading harness
Clone https://github.com/Jivraj-18/tds-p1-t2-2026-telegram-bot, point it at
your bot's username, and add your own sample questions to
`evals/questions.json` to dry-run before grading.

## Files

- `api/webhook.js` — Telegram webhook handler; runs the agent, logs, replies.
- `api/setwebhook.js` — visit once after each deploy to (re)register the
  webhook URL with Telegram (handles Vercel's auto-generated domain).
- `lib/agent.js` — calls Claude with web search enabled; forces strict
  single-JSON-object output; extracts the JSON robustly from the response.
- `lib/log.js` — appends run entries as JSONL to a public Gist, and stores
  a small rolling per-chat history in a second gist file so multi-turn
  conversations work even across serverless cold starts.

## Notes / limitations

- Vercel serverless functions are stateless; conversation history is
  persisted externally (in the Gist) rather than in memory, so multi-turn
  works reliably.
- The Gist log is intentionally simple (no external DB needed) and remains
  publicly `wget`-able as required.
- If Telegram delivers an update before webhook registration finishes
  propagating, just resend the message — this is a one-time setup step.

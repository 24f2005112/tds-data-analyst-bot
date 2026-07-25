const fetch = require('node-fetch');

// We keep ONE public gist for the whole bot's run log.
// GIST_ID and GITHUB_TOKEN come from environment variables set in Vercel.
// The gist must already exist (created once, see README) so we always know
// its stable raw URL.

const GIST_ID = process.env.LOG_GIST_ID;
const GIST_USER = process.env.LOG_GIST_USER; // your GitHub username, owner of the gist
const GITHUB_TOKEN = process.env.LOG_GITHUB_TOKEN;
const LOG_FILENAME = 'run.jsonl';

async function getCurrentLogContent() {
  const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
    headers: {
      Authorization: `token ${GITHUB_TOKEN}`,
      'User-Agent': 'tds-data-analyst-bot',
    },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch gist: ${res.status} ${await res.text()}`);
  }
  const data = await res.json();
  const file = data.files[LOG_FILENAME];
  return file ? file.content : '';
}

async function appendLog(entry) {
  try {
    const existing = await getCurrentLogContent();
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
    const updated = existing ? `${existing}\n${line}` : line;

    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      method: 'PATCH',
      headers: {
        Authorization: `token ${GITHUB_TOKEN}`,
        'User-Agent': 'tds-data-analyst-bot',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        files: {
          [LOG_FILENAME]: { content: updated },
        },
      }),
    });
    if (!res.ok) {
      console.error('Failed to update gist log:', res.status, await res.text());
    }
  } catch (err) {
    console.error('appendLog error:', err);
  }
}

function getLogUrl() {
  // This form (no commit SHA) always redirects to the LATEST revision of the
  // file, so the URL you register never changes even as the log grows.
  return `https://gist.githubusercontent.com/${GIST_USER}/${GIST_ID}/raw/${LOG_FILENAME}`;
}

// --- Persistent per-chat history, stored as a second file in the same gist ---
// This survives cold starts, unlike an in-memory Map.

const HISTORY_FILENAME = 'chat_history.json';

async function getHistoryStore() {
  try {
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      headers: {
        Authorization: `token ${GITHUB_TOKEN}`,
        'User-Agent': 'tds-data-analyst-bot',
      },
    });
    if (!res.ok) return {};
    const data = await res.json();
    const file = data.files[HISTORY_FILENAME];
    if (!file || !file.content) return {};
    try {
      return JSON.parse(file.content);
    } catch (e) {
      return {};
    }
  } catch (err) {
    console.error('getHistoryStore error:', err);
    return {};
  }
}

async function saveHistoryStore(store) {
  try {
    const res = await fetch(`https://api.github.com/gists/${GIST_ID}`, {
      method: 'PATCH',
      headers: {
        Authorization: `token ${GITHUB_TOKEN}`,
        'User-Agent': 'tds-data-analyst-bot',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        files: {
          [HISTORY_FILENAME]: { content: JSON.stringify(store) },
        },
      }),
    });
    if (!res.ok) {
      console.error('Failed to save chat history:', res.status, await res.text());
    }
  } catch (err) {
    console.error('saveHistoryStore error:', err);
  }
}

async function getChatHistory(chatId) {
  const store = await getHistoryStore();
  return store[chatId] || [];
}

async function appendChatTurn(chatId, turn, maxTurns = 10) {
  const store = await getHistoryStore();
  const hist = store[chatId] || [];
  hist.push(turn);
  while (hist.length > maxTurns) hist.shift();
  store[chatId] = hist;
  await saveHistoryStore(store);
  return hist;
}

module.exports = {
  appendLog,
  getLogUrl,
  getChatHistory,
  appendChatTurn,
};

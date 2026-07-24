const fetch = require('node-fetch');

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
const MODEL = 'claude-sonnet-4-5-20250929'; // adjust if you have access to a newer alias

/**
 * conversation: array of {role: 'user'|'assistant', content: string}
 * The LAST user message is the one we must answer, per the task spec
 * ("some tasks are multi-turn ... answer the last one").
 *
 * Returns { rawModelText, toolCallsLog } so the caller can log everything
 * and extract the final JSON object.
 */
async function runAgent(conversation) {
  const systemPrompt = `You are a rigorous data analyst agent.
You will receive a short conversation from a user. The LAST user message
contains one data-analysis question, and it will explicitly specify the
exact JSON shape to reply with, e.g.:
  Reply with ONLY this JSON object and nothing else: {"answer": {...}, "log_url": "<url>"}

Your job:
1. Read the question carefully, including any earlier turns for context.
2. If it references a public dataset (MOSPI, data.gov.in, census, etc.),
   use web search to find the actual current figures. Do not guess or
   fabricate numbers.
3. If data is embedded directly in the message, use that data and compute
   precisely (do arithmetic carefully, double-check).
4. Work out the single correct answer, in the exact shape requested.
5. Your FINAL reply must be EXACTLY one JSON object and nothing else --
   no markdown fences, no commentary, no explanation before or after.
   Use the exact keys and nesting the question asked for in "answer".
   For "log_url" just put the placeholder string "LOG_URL_PLACEHOLDER"
   -- the calling system will replace it with the real log URL, so you
   MUST include that literal placeholder text as the value of log_url.

Be precise. If the question asks for a specific number, state, name, or
category, match the requested format exactly (e.g. correct capitalisation,
correct number of decimal places if specified, exact key names given).`;

  const messages = conversation.map((m) => ({ role: m.role, content: m.content }));

  const body = {
    model: MODEL,
    max_tokens: 4096,
    system: systemPrompt,
    messages,
    tools: [
      {
        type: 'web_search_20250305',
        name: 'web_search',
      },
    ],
  };

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Anthropic API error ${res.status}: ${errText}`);
  }

  const data = await res.json();

  // Extract all text blocks (final answer) and keep tool_use/tool_result
  // blocks for logging/debugging.
  const textBlocks = data.content.filter((c) => c.type === 'text').map((c) => c.text);
  const toolBlocks = data.content.filter((c) => c.type !== 'text');

  const finalText = textBlocks.join('\n').trim();

  return { finalText, toolBlocks, rawResponse: data };
}

/**
 * Extracts the first well-formed top-level JSON object from a string,
 * even if the model added stray whitespace/newlines around it.
 */
function extractJsonObject(text) {
  const start = text.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '{') depth++;
    if (text[i] === '}') depth--;
    if (depth === 0) {
      const candidate = text.slice(start, i + 1);
      try {
        return JSON.parse(candidate);
      } catch (e) {
        return null;
      }
    }
  }
  return null;
}

module.exports = { runAgent, extractJsonObject };

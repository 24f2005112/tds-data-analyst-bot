const fetch = require('node-fetch');

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
// gpt-5 (or whatever current flagship you have access to) works well here.
// Override via env var if your account has a different model available.
const MODEL = process.env.OPENAI_MODEL || 'gpt-5';

const SYSTEM_PROMPT = `You are a rigorous data analyst agent.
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

/**
 * conversation: array of {role: 'user'|'assistant', content: string}
 * The LAST user message is the one we must answer, per the task spec
 * ("some tasks are multi-turn ... answer the last one").
 *
 * Returns { finalText, toolBlocks, rawResponse } so the caller can log
 * everything and extract the final JSON object.
 */
async function runAgent(conversation) {
  // Responses API accepts a list of role/content messages directly as
  // `input`. Roles map straightforwardly: 'user' and 'assistant'.
  const input = conversation.map((m) => ({
    role: m.role === 'model' ? 'assistant' : m.role,
    content: m.content,
  }));

  const body = {
    model: MODEL,
    instructions: SYSTEM_PROMPT,
    input,
    tools: [{ type: 'web_search' }],
    max_output_tokens: 4096,
  };

  const res = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error ${res.status}: ${errText}`);
  }

  const data = await res.json();

  // Prefer the convenience field if present; otherwise assemble text from
  // the typed output array (message items containing output_text parts).
  let finalText = data.output_text;

  if (!finalText) {
    const messageItems = (data.output || []).filter((item) => item.type === 'message');
    const textParts = [];
    for (const item of messageItems) {
      for (const part of item.content || []) {
        if (part.type === 'output_text' && part.text) {
          textParts.push(part.text);
        }
      }
    }
    finalText = textParts.join('\n').trim();
  }

  // Keep non-message items (e.g. web_search_call) for logging/debugging.
  const toolBlocks = (data.output || []).filter((item) => item.type !== 'message');

  return { finalText: (finalText || '').trim(), toolBlocks, rawResponse: data };
}

/**
 * Extracts the first well-formed top-level JSON object from a string,
 * even if the model added stray whitespace/newlines/markdown fences.
 */
function extractJsonObject(text) {
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '');

  const start = cleaned.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  for (let i = start; i < cleaned.length; i++) {
    if (cleaned[i] === '{') depth++;
    if (cleaned[i] === '}') depth--;
    if (depth === 0) {
      const candidate = cleaned.slice(start, i + 1);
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

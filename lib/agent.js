const fetch = require('node-fetch');

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
// Model string format is "provider/model", e.g. "openai/gpt-5.2" or
// "anthropic/claude-sonnet-4.5" or "google/gemini-2.5-flash". Pick whatever
// your OpenRouter account has credit/access for.
const MODEL = process.env.OPENROUTER_MODEL || 'openai/gpt-4o';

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
  // OpenRouter's chat completions endpoint is OpenAI-compatible: a flat
  // messages array with role 'system' | 'user' | 'assistant'.
  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...conversation.map((m) => ({
      role: m.role === 'model' ? 'assistant' : m.role,
      content: m.content,
    })),
  ];

  const body = {
    model: MODEL,
    messages,
    tools: [{ type: 'openrouter:web_search' }],
    max_tokens: 4096,
    temperature: 0,
  };

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${OPENROUTER_API_KEY}`,
      'content-type': 'application/json',
      // Optional but recommended by OpenRouter for their dashboard/rankings.
      'HTTP-Referer': process.env.OPENROUTER_SITE_URL || 'https://github.com',
      'X-Title': 'TDS Data Analyst Telegram Bot',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenRouter API error ${res.status}: ${errText}`);
  }

  const data = await res.json();

  const choice = data.choices && data.choices[0];
  if (!choice || !choice.message) {
    throw new Error(`OpenRouter API returned no choices: ${JSON.stringify(data)}`);
  }

  const finalText = (choice.message.content || '').trim();

  // Keep any tool-call related info for logging/debugging.
  const toolBlocks = {
    tool_calls: choice.message.tool_calls || null,
    usage: data.usage || null,
  };

  return { finalText, toolBlocks, rawResponse: data };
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

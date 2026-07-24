const fetch = require('node-fetch');

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
// gemini-2.0-flash is fast and supports Google Search grounding, which is
// what we need to look up MOSPI / public-dataset figures. You can swap this
// for a newer model string once you confirm access in Google AI Studio.
const MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

const SYSTEM_PROMPT = `You are a rigorous data analyst agent.
You will receive a short conversation from a user. The LAST user message
contains one data-analysis question, and it will explicitly specify the
exact JSON shape to reply with, e.g.:
  Reply with ONLY this JSON object and nothing else: {"answer": {...}, "log_url": "<url>"}

Your job:
1. Read the question carefully, including any earlier turns for context.
2. If it references a public dataset (MOSPI, data.gov.in, census, etc.),
   use Google Search grounding to find the actual current figures. Do not
   guess or fabricate numbers.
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
  // Gemini uses role "user" / "model" (not "assistant"), and content is
  // nested under contents[].parts[].text rather than a flat string.
  const contents = conversation.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const body = {
    system_instruction: {
      parts: [{ text: SYSTEM_PROMPT }],
    },
    contents,
    tools: [{ google_search: {} }],
    generationConfig: {
      maxOutputTokens: 4096,
      temperature: 0,
    },
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'x-goog-api-key': GEMINI_API_KEY,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error ${res.status}: ${errText}`);
  }

  const data = await res.json();

  const candidate = data.candidates && data.candidates[0];
  if (!candidate) {
    throw new Error(`Gemini API returned no candidates: ${JSON.stringify(data)}`);
  }

  const parts = (candidate.content && candidate.content.parts) || [];
  const finalText = parts
    .map((p) => p.text || '')
    .join('\n')
    .trim();

  // Grounding metadata (search queries used, sources) is useful to keep in
  // the log for debugging/grading transparency, in place of Anthropic's
  // tool_use/tool_result blocks.
  const toolBlocks = candidate.groundingMetadata || null;

  return { finalText, toolBlocks, rawResponse: data };
}

/**
 * Extracts the first well-formed top-level JSON object from a string,
 * even if the model added stray whitespace/newlines/markdown fences.
 */
function extractJsonObject(text) {
  // Strip common markdown code-fence wrapping first, just in case.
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

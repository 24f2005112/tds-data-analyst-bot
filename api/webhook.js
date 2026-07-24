const fetch = require('node-fetch');
const { runAgent, extractJsonObject } = require('../lib/agent');
const { appendLog, getLogUrl, getChatHistory, appendChatTurn } = require('../lib/log');

const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_API = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;
const MAX_HISTORY_TURNS = 10;

async function sendMessage(chatId, text) {
  await fetch(`${TELEGRAM_API}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.status(200).send('OK - webhook alive');
    return;
  }

  try {
    const update = req.body;
    const message = update.message || update.edited_message;

    if (!message || !message.text) {
      res.status(200).json({ ok: true });
      return;
    }

    const chatId = message.chat.id;
    const userText = message.text;

    // Update rolling history for this chat (persisted in the gist so it
    // survives cold starts between messages).
    const history = await appendChatTurn(chatId, { role: 'user', content: userText }, MAX_HISTORY_TURNS);

    const { finalText, toolBlocks } = await runAgent(history);

    let parsed = extractJsonObject(finalText);

    const logUrl = getLogUrl();

    if (!parsed || typeof parsed !== 'object' || !('answer' in parsed)) {
      // Fallback: log the failure, still reply with best-effort JSON shape.
      await appendLog({
        chat_id: chatId,
        user_text: userText,
        model_raw_output: finalText,
        tool_blocks: toolBlocks,
        status: 'parse_failed',
      });
      await sendMessage(
        chatId,
        JSON.stringify({ answer: null, log_url: logUrl })
      );
      res.status(200).json({ ok: true });
      return;
    }

    parsed.log_url = logUrl;

    await appendLog({
      chat_id: chatId,
      user_text: userText,
      model_raw_output: finalText,
      tool_blocks: toolBlocks,
      final_answer: parsed,
      status: 'ok',
    });

    // Track assistant turn in history too, for multi-turn context.
    await appendChatTurn(chatId, { role: 'assistant', content: finalText }, MAX_HISTORY_TURNS);

    await sendMessage(chatId, JSON.stringify(parsed));

    res.status(200).json({ ok: true });
  } catch (err) {
    console.error('webhook error:', err);
    try {
      await appendLog({ status: 'error', error: String(err) });
    } catch (_) {}
    res.status(200).json({ ok: true }); // always 200 so Telegram doesn't retry-storm
  }
};

const fetch = require('node-fetch');

const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

module.exports = async (req, res) => {
  try {
    // Auto-detect this deployment's own host from the request, so you don't
    // have to hardcode the Vercel URL.
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    const proto = req.headers['x-forwarded-proto'] || 'https';
    const webhookUrl = `${proto}://${host}/api/webhook`;

    const tgRes = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_TOKEN}/setWebhook?url=${encodeURIComponent(webhookUrl)}`
    );
    const data = await tgRes.json();

    res.status(200).json({ webhookUrl, telegramResponse: data });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
};

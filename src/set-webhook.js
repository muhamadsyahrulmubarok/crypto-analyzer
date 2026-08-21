import "dotenv/config";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim();
const SECRET = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const BASE = (process.env.PUBLIC_BASE_URL || "https://crypto.syahrul.web.id").replace(/\/$/, "");

if (!TOKEN || !SECRET) {
  console.error("TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET are required");
  process.exit(1);
}

const url = `${BASE}/telegram/webhook`;
const res = await fetch(`https://api.telegram.org/bot${TOKEN}/setWebhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    url,
    secret_token: SECRET,
    drop_pending_updates: true,
    allowed_updates: ["message"],
  }),
});

const data = await res.json();
console.log(JSON.stringify(data, null, 2));
if (!data.ok) process.exit(1);

/**
 * Discord webhook notifier for early-access server requests.
 * Escapes Discord markdown/mentions, truncates all fields, enforces a 5s timeout,
 * and never logs personal details or secrets.
 */

function sanitizeDiscordField(value, maxLen = 200) {
  const str = String(value == null ? "" : value)
    .replace(/\r?\n+/g, " ")
    .replace(/([\\*_~`|<>@])/g, "\\$1")
    .trim();
  if (!str) return "—";
  if (str.length <= maxLen) return str;
  return `${str.slice(0, Math.max(0, maxLen - 3))}...`;
}

function buildDiscordPayload(record) {
  const priceLabel = `${record.currency} ${record.quotedPrice}`;
  const fields = [
    { name: "Reference", value: sanitizeDiscordField(record.reference, 40), inline: true },
    { name: "Plan", value: sanitizeDiscordField(record.planName, 60), inline: true },
    { name: "Price", value: sanitizeDiscordField(priceLabel, 40), inline: true },
    { name: "Country", value: sanitizeDiscordField(record.country, 80), inline: true },
    { name: "Contact Method", value: sanitizeDiscordField(record.contactMethod, 40), inline: true },
    { name: "Contact", value: sanitizeDiscordField(record.contact, 160), inline: true },
    { name: "Server Name", value: sanitizeDiscordField(record.serverName, 60), inline: true },
    { name: "Software", value: sanitizeDiscordField(`${record.software} (${record.version})`, 100), inline: true },
    { name: "Notes", value: sanitizeDiscordField(record.notes || "None", 500), inline: false },
  ];

  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `New Server Request: ${sanitizeDiscordField(record.reference, 40)}`,
        color: 0x3b82f6,
        fields,
        timestamp: record.createdAt || new Date().toISOString(),
      },
    ],
  };
}

async function postDiscordPayload(payload, url, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res || !res.ok) {
      console.warn("Discord notification failed with non-OK status.");
      return false;
    }
    return true;
  } catch {
    console.warn("Discord notification failed.");
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function sendDiscord(record, { webhookUrl = process.env.DISCORD_WEBHOOK_URL, fetchImpl = globalThis.fetch } = {}) {
  const url = typeof webhookUrl === "string" ? webhookUrl.trim() : "";
  if (!url || typeof fetchImpl !== "function") {
    return false;
  }
  return postDiscordPayload(buildDiscordPayload(record), url, fetchImpl);
}

function buildContactDiscordPayload(record) {
  const isAbuse = record.category === "Report abuse";
  const fields = [
    { name: "Reference", value: sanitizeDiscordField(record.reference, 40), inline: true },
    { name: "Category", value: sanitizeDiscordField(record.category, 60), inline: true },
    { name: "Name", value: sanitizeDiscordField(record.name, 100), inline: true },
    { name: "Email", value: sanitizeDiscordField(record.email, 140), inline: true },
  ];
  if (record.serverName) {
    fields.push({ name: "Server Name", value: sanitizeDiscordField(record.serverName, 80), inline: true });
  }
  fields.push({ name: "Message", value: sanitizeDiscordField(record.message, 1000), inline: false });

  return {
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: isAbuse ? "ABUSE REPORT" : "New message",
        color: isAbuse ? 0xdc2626 : 0x3b82f6,
        fields,
        timestamp: record.createdAt || new Date().toISOString(),
      },
    ],
  };
}

async function sendContactDiscord(
  record,
  {
    webhookUrl = process.env.DISCORD_CONTACT_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL,
    fetchImpl = globalThis.fetch,
  } = {}
) {
  const url = typeof webhookUrl === "string" ? webhookUrl.trim() : "";
  if (!url || typeof fetchImpl !== "function") {
    return false;
  }
  return postDiscordPayload(buildContactDiscordPayload(record), url, fetchImpl);
}

module.exports = {
  sanitizeDiscordField,
  buildDiscordPayload,
  sendDiscord,
  buildContactDiscordPayload,
  sendContactDiscord,
};

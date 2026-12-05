/**
 * RFC 6238 TOTP (HMAC-SHA1, 30-second step, 6 digits) using node:crypto.
 */

const crypto = require("crypto");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buffer) {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const cleaned = String(str || "")
    .toUpperCase()
    .replace(/[\s=-]+/g, "");
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error("Invalid base32 character");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function generateSecret() {
  return base32Encode(crypto.randomBytes(20));
}

function formatSecretGroups(secret) {
  return String(secret || "").replace(/(.{4})/g, "$1 ").trim();
}

function otpauthUrl(email, secret, issuer = "ARCTERYX") {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

function hotpAt(secretBuffer, counter, digits = 6) {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac("sha1", secretBuffer).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binCode % mod).padStart(digits, "0");
}

function totpAt(secretBase32OrBuffer, timeMs = Date.now(), stepSeconds = 30, digits = 6) {
  const key = Buffer.isBuffer(secretBase32OrBuffer)
    ? secretBase32OrBuffer
    : base32Decode(secretBase32OrBuffer);
  const step = Math.floor(Math.floor(timeMs / 1000) / stepSeconds);
  return hotpAt(key, step, digits);
}

function verifyTotp(
  secretBase32,
  code,
  { nowMs = Date.now(), stepSeconds = 30, window = 1, lastAcceptedStep = null } = {}
) {
  const normalized = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized) || !secretBase32) {
    return { valid: false };
  }

  let key;
  try {
    key = base32Decode(secretBase32);
  } catch {
    return { valid: false };
  }

  const currentStep = Math.floor(Math.floor(nowMs / 1000) / stepSeconds);
  const codeBuf = Buffer.from(normalized, "utf8");

  for (let offset = -window; offset <= window; offset += 1) {
    const step = currentStep + offset;
    if (step < 0) continue;
    const expected = hotpAt(key, step, 6);
    const expectedBuf = Buffer.from(expected, "utf8");
    if (crypto.timingSafeEqual(codeBuf, expectedBuf)) {
      if (lastAcceptedStep !== null && lastAcceptedStep !== undefined && step <= lastAcceptedStep) {
        return { valid: false, replayed: true };
      }
      return { valid: true, step };
    }
  }

  return { valid: false };
}

module.exports = {
  base32Encode,
  base32Decode,
  generateSecret,
  formatSecretGroups,
  otpauthUrl,
  hotpAt,
  totpAt,
  verifyTotp,
};

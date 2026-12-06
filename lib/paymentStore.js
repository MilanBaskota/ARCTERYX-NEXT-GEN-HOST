const fs = require("fs");
const path = require("path");
const { writeStaffAtomic } = require("./staff");
const { withFileLock } = require("./stateStore");
const { CURRENCIES, tryParseAmount } = require("./money");
const { todayKathmandu, addDaysYmd, isValidYmd } = require("./dates");

const DEFAULT_PAYMENTS_FILE = path.join(__dirname, "..", "data", "private", "payments.json");
const TXN_REF_RE = /^[A-Za-z0-9\-_/.]{4,64}$/;
const KINDS = new Set(["payment", "refund"]);

function readPaymentsSync(paymentsFile = DEFAULT_PAYMENTS_FILE) {
  if (!fs.existsSync(paymentsFile)) return [];
  const raw = fs.readFileSync(paymentsFile, "utf8").trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function normalizeTxnRefKey(txnRef) {
  return String(txnRef || "")
    .trim()
    .toUpperCase()
    .replace(/[\s\-/.]/g, "");
}

function nextPaymentId(records) {
  let maxNum = 0;
  for (const r of records) {
    const m = /^PAY-(\d+)$/.exec(String(r?.id || ""));
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `PAY-${String(maxNum + 1).padStart(6, "0")}`;
}

function computeNetRecordedMinor(records, requestReference, currency) {
  let net = 0;
  for (const r of records) {
    if (!r || r.status !== "recorded") continue;
    if (r.requestReference !== requestReference) continue;
    if (currency && r.currency !== currency) continue;
    if (r.kind === "payment") net += r.amountMinor;
    else if (r.kind === "refund") net -= r.amountMinor;
  }
  return net;
}

function summarizePaymentsByMonth(records, month) {
  const summary = {
    NPR: { paymentsMinor: 0, refundsMinor: 0, netMinor: 0, count: 0 },
    INR: { paymentsMinor: 0, refundsMinor: 0, netMinor: 0, count: 0 },
  };
  for (const r of records) {
    if (!r || r.status !== "recorded") continue;
    if (month && String(r.receivedOn || "").slice(0, 7) !== month) continue;
    const bucket = summary[r.currency];
    if (!bucket) continue;
    bucket.count += 1;
    if (r.kind === "payment") {
      bucket.paymentsMinor += r.amountMinor;
      bucket.netMinor += r.amountMinor;
    } else if (r.kind === "refund") {
      bucket.refundsMinor += r.amountMinor;
      bucket.netMinor -= r.amountMinor;
    }
  }
  return summary;
}

async function createPayment(
  input,
  {
    actorId,
    expectedCurrency,
    quotedMinor,
    requestCreatedAt,
    nowMs = Date.now(),
    paymentsFile = DEFAULT_PAYMENTS_FILE,
  }
) {
  const body = input && typeof input === "object" ? input : {};
  const kind = typeof body.kind === "string" ? body.kind.trim() : "payment";
  const requestReference = typeof body.requestReference === "string" ? body.requestReference.trim() : "";
  const serverId = typeof body.serverId === "string" && body.serverId.trim() ? body.serverId.trim() : null;
  const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "";
  const receivedOn = typeof body.receivedOn === "string" ? body.receivedOn.trim() : "";
  const method = typeof body.method === "string" ? body.method.trim() : "";
  const txnRef = typeof body.txnRef === "string" ? body.txnRef.trim() : "";
  const note = typeof body.note === "string" ? body.note.trim() : "";
  const clientKey = typeof body.clientKey === "string" && body.clientKey.trim() ? body.clientKey.trim().slice(0, 100) : null;

  if (body.verifiedInOwnAccount !== true) {
    return {
      ok: false,
      statusCode: 400,
      code: "VERIFICATION_REQUIRED",
      message: "Confirm the money is in your own account or statement before recording it.",
    };
  }

  const fields = {};
  if (!KINDS.has(kind)) fields.kind = "Kind must be payment or refund.";
  if (!requestReference) fields.requestReference = "Request reference is required.";
  if (!CURRENCIES.has(currency)) fields.currency = "Currency must be NPR or INR.";
  if (expectedCurrency && currency && currency !== expectedCurrency) {
    fields.currency = `Currency must match ${expectedCurrency}.`;
  }

  const parsedAmt = tryParseAmount(String(body.amount ?? ""));
  if (!parsedAmt.ok) {
    fields.amount = parsedAmt.message;
  }

  if (!isValidYmd(receivedOn)) {
    fields.receivedOn = "receivedOn must be a valid YYYY-MM-DD date.";
  } else {
    const tomorrow = addDaysYmd(todayKathmandu(nowMs), 1);
    if (receivedOn > tomorrow) {
      fields.receivedOn = `receivedOn cannot be after ${tomorrow}.`;
    }
  }

  if (method.length < 2 || method.length > 60) {
    fields.method = "Method must be between 2 and 60 characters.";
  }

  if (!TXN_REF_RE.test(txnRef)) {
    fields.txnRef = "Transaction reference must be 4-64 characters (A-Z, a-z, 0-9, -, _, /, .).";
  }

  if (note.length > 500) {
    fields.note = "Note must be 500 characters or fewer.";
  }

  if (Object.keys(fields).length > 0) {
    return {
      ok: false,
      statusCode: 400,
      code: "VALIDATION",
      message: "Please fix the highlighted payment fields.",
      fields,
    };
  }

  const txnRefKey = normalizeTxnRefKey(txnRef);
  if (txnRefKey.length < 2) {
    return {
      ok: false,
      statusCode: 400,
      code: "VALIDATION",
      message: "Transaction reference must contain alphanumeric characters.",
      fields: { txnRef: "Invalid transaction reference." },
    };
  }

  return withFileLock(paymentsFile, async () => {
    const records = readPaymentsSync(paymentsFile);

    if (clientKey) {
      const existingByClientKey = records.find((r) => r && r.clientKey === clientKey);
      if (existingByClientKey) {
        return { ok: true, idempotent: true, record: existingByClientKey, warnings: [] };
      }
    }

    const dupRef = records.find((r) => r && r.txnRefKey === txnRefKey);
    if (dupRef) {
      return {
        ok: false,
        statusCode: 409,
        code: "DUPLICATE_REFERENCE",
        message: `Transaction reference already exists (${dupRef.id}).`,
        existingId: dupRef.id,
      };
    }

    // Soft warnings
    const warnings = [];
    const amountMinor = parsedAmt.minor;
    if (Number.isInteger(quotedMinor) && quotedMinor > 0) {
      if (amountMinor !== quotedMinor) {
        warnings.push("Amount differs from the request quote.");
      }
      if (amountMinor > Math.floor(quotedMinor * 1.5)) {
        warnings.push("Amount is more than 1.5 times the request quote.");
      }
    }

    if (requestCreatedAt) {
      const reqYmd = todayKathmandu(Date.parse(requestCreatedAt));
      if (isValidYmd(reqYmd) && receivedOn < reqYmd) {
        warnings.push("Received date is before the request was created.");
      }
    }

    const tenMinsAgo = nowMs - 10 * 60 * 1000;
    const possibleDup = records.some((r) => {
      if (!r || r.status !== "recorded") return false;
      const createdMs = Date.parse(r.createdAt);
      return (
        Number.isFinite(createdMs) &&
        createdMs >= tenMinsAgo &&
        r.amountMinor === amountMinor &&
        String(r.method || "").toLowerCase() === method.toLowerCase() &&
        r.receivedOn === receivedOn
      );
    });
    if (possibleDup) {
      warnings.push("Possible duplicate: same amount, method, and date recorded within the last 10 minutes.");
    }

    if (body.dryRun === true) {
      return { ok: true, dryRun: true, idempotent: false, record: null, warnings };
    }

    const record = {
      id: nextPaymentId(records),
      createdAt: new Date(nowMs).toISOString(),
      createdBy: actorId,
      kind,
      requestReference,
      serverId,
      amountMinor,
      currency,
      receivedOn,
      method,
      txnRef,
      txnRefKey,
      note,
      verifiedInOwnAccount: true,
      status: "recorded",
      voidedAt: null,
      voidedBy: null,
      voidReason: null,
      clientKey,
    };

    records.push(record);
    await writeStaffAtomic(records, paymentsFile);
    return { ok: true, idempotent: false, record, warnings };
  });
}

async function voidPayment(id, { reason, actorId, nowMs = Date.now(), paymentsFile = DEFAULT_PAYMENTS_FILE }) {
  const cleanReason = typeof reason === "string" ? reason.trim() : "";
  if (cleanReason.length < 10 || cleanReason.length > 300) {
    return {
      ok: false,
      statusCode: 400,
      code: "VALIDATION",
      message: "Void reason must be between 10 and 300 characters.",
    };
  }

  return withFileLock(paymentsFile, async () => {
    const records = readPaymentsSync(paymentsFile);
    const idx = records.findIndex((r) => r && r.id === id);
    if (idx === -1) {
      return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Payment not found." };
    }
    const target = records[idx];
    if (target.status === "voided") {
      return { ok: false, statusCode: 409, code: "ALREADY_VOIDED", message: "Payment is already voided." };
    }

    const updated = {
      ...target,
      status: "voided",
      voidedAt: new Date(nowMs).toISOString(),
      voidedBy: actorId,
      voidReason: cleanReason,
    };
    records[idx] = updated;
    await writeStaffAtomic(records, paymentsFile);
    return { ok: true, record: updated, records };
  });
}

module.exports = {
  DEFAULT_PAYMENTS_FILE,
  readPaymentsSync,
  normalizeTxnRefKey,
  computeNetRecordedMinor,
  summarizePaymentsByMonth,
  createPayment,
  voidPayment,
};

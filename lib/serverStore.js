const fs = require("fs");
const path = require("path");
const { writeStaffAtomic } = require("./staff");
const { withFileLock } = require("./stateStore");
const { todayKathmandu, addDaysYmd, addMonthsClamped, isValidYmd } = require("./dates");

const DEFAULT_SERVERS_FILE = path.join(__dirname, "..", "data", "private", "servers.json");
const DEFAULT_CAPACITY_FILE = path.join(__dirname, "..", "data", "private", "capacity.json");
const DEFAULT_PLANS_FILE = path.join(__dirname, "..", "data", "plans.json");
const DEFAULT_SELLABLE_MB = 18432;

const SERVER_TRANSITIONS = {
  active: new Set(["suspended", "terminated"]),
  suspended: new Set(["active", "terminated"]),
  terminated: new Set([]),
};

function readServersSync(serversFile = DEFAULT_SERVERS_FILE) {
  if (!fs.existsSync(serversFile)) return [];
  const raw = fs.readFileSync(serversFile, "utf8").trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

function readCapacitySync(capacityFile = DEFAULT_CAPACITY_FILE) {
  if (!fs.existsSync(capacityFile)) return { sellableMB: DEFAULT_SELLABLE_MB };
  const raw = fs.readFileSync(capacityFile, "utf8").trim();
  if (!raw) return { sellableMB: DEFAULT_SELLABLE_MB };
  const parsed = JSON.parse(raw);
  const sellableMB = Number.isInteger(parsed?.sellableMB) && parsed.sellableMB > 0 ? parsed.sellableMB : DEFAULT_SELLABLE_MB;
  return { sellableMB };
}

async function writeCapacity(sellableMB, capacityFile = DEFAULT_CAPACITY_FILE) {
  if (!Number.isInteger(sellableMB) || sellableMB < 1024 || sellableMB > 1048576) {
    return {
      ok: false,
      statusCode: 400,
      code: "VALIDATION",
      message: "sellableMB must be a whole number between 1024 and 1048576.",
    };
  }
  return withFileLock(capacityFile, async () => {
    const next = { sellableMB };
    await writeStaffAtomic(next, capacityFile);
    return { ok: true, capacity: next };
  });
}

function nextServerId(records) {
  let maxNum = 0;
  for (const r of records) {
    const m = /^SRV-(\d+)$/.exec(String(r?.id || ""));
    if (m) {
      const n = Number(m[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `SRV-${String(maxNum + 1).padStart(6, "0")}`;
}

function computeUsedRamMB(servers) {
  let usedMB = 0;
  for (const s of servers) {
    if (s && (s.status === "active" || s.status === "suspended")) {
      usedMB += Number(s.ramMB) || 0;
    }
  }
  return usedMB;
}

function computeRenewalFlags(server, todayYmd) {
  const graceEnds = isValidYmd(server.renewsOn) ? addDaysYmd(server.renewsOn, 3) : null;
  const soonCutoff = addDaysYmd(todayYmd, 7);
  const dueSoon =
    server.status === "active" &&
    isValidYmd(server.renewsOn) &&
    server.renewsOn >= todayYmd &&
    server.renewsOn <= soonCutoff;
  const overdue =
    (server.status === "active" || server.status === "suspended") &&
    isValidYmd(server.renewsOn) &&
    server.renewsOn < todayYmd;
  const suspendDue =
    server.status === "active" &&
    Boolean(graceEnds) &&
    todayYmd > graceEnds;
  const deleteDue =
    server.status === "terminated" &&
    isValidYmd(server.terminatedOn) &&
    todayYmd >= addDaysYmd(server.terminatedOn, 7);
  return { graceEnds, dueSoon, overdue, suspendDue, deleteDue };
}

function summarizeRenewals(servers, nowMs = Date.now()) {
  const todayYmd = todayKathmandu(nowMs);
  let dueSoon = 0;
  let overdue = 0;
  let suspendDue = 0;
  let deleteDue = 0;
  for (const s of servers) {
    if (!s) continue;
    const f = computeRenewalFlags(s, todayYmd);
    if (f.dueSoon) dueSoon += 1;
    if (f.overdue) overdue += 1;
    if (f.suspendDue) suspendDue += 1;
    if (f.deleteDue) deleteDue += 1;
  }
  return { todayYmd, dueSoon, overdue, suspendDue, deleteDue };
}

function lookupPlanSnapshot(planId, reqRec, plansFile = DEFAULT_PLANS_FILE) {
  let plans = [];
  try {
    if (fs.existsSync(plansFile)) {
      const parsed = JSON.parse(fs.readFileSync(plansFile, "utf8"));
      if (Array.isArray(parsed)) plans = parsed;
    }
  } catch {
    plans = [];
  }
  const plan = plans.find((p) => p && p.id === planId);
  const ramGb = Number(plan?.ramGb) || 2;
  const diskGB = Number(plan?.storageGb) || 10;
  const vcores = Number(plan?.vCores) || 1;
  const planName = plan?.name || reqRec.planName || planId || "Custom";
  return {
    planId: planId || "custom",
    planName,
    ramMB: ramGb * 1024,
    diskGB,
    vcores,
  };
}

async function createServerForRequest(
  reqRec,
  customerId,
  serverInput = {},
  {
    actorId,
    overrideCapacityReason = "",
    nowMs = Date.now(),
    serversFile = DEFAULT_SERVERS_FILE,
    capacityFile = DEFAULT_CAPACITY_FILE,
    plansFile = DEFAULT_PLANS_FILE,
  } = {}
) {
  const panelServerId = typeof serverInput.panelServerId === "string" ? serverInput.panelServerId.trim() : "";
  const address = typeof serverInput.address === "string" ? serverInput.address.trim() : "";
  const todayYmd = todayKathmandu(nowMs);
  const renewsOn =
    typeof serverInput.renewsOn === "string" && serverInput.renewsOn.trim()
      ? serverInput.renewsOn.trim()
      : addMonthsClamped(todayYmd, 1);

  if (panelServerId.length > 64) {
    return { ok: false, statusCode: 400, code: "VALIDATION", message: "panelServerId must be 64 characters or fewer." };
  }
  if (address.length > 120) {
    return { ok: false, statusCode: 400, code: "VALIDATION", message: "address must be 120 characters or fewer." };
  }
  if (!isValidYmd(renewsOn)) {
    return { ok: false, statusCode: 400, code: "VALIDATION", message: "renewsOn must be a valid YYYY-MM-DD date." };
  }

  const snap = lookupPlanSnapshot(reqRec.planId, reqRec, plansFile);
  const cleanOverride = typeof overrideCapacityReason === "string" ? overrideCapacityReason.trim() : "";

  return withFileLock(serversFile, async () => {
    const servers = readServersSync(serversFile);
    const existing = servers.find((s) => s && s.requestReference === reqRec.reference);
    if (existing) {
      return { ok: true, idempotent: true, server: existing, capacityOverridden: false };
    }

    const cap = readCapacitySync(capacityFile);
    const usedMB = computeUsedRamMB(servers);
    if (usedMB + snap.ramMB > cap.sellableMB) {
      if (cleanOverride.length < 10) {
        return {
          ok: false,
          statusCode: 409,
          code: "OUT_OF_CAPACITY",
          message: `Adding ${snap.ramMB} MB exceeds sellable capacity (${usedMB}/${cap.sellableMB} MB used).`,
          usedMB,
          sellableMB: cap.sellableMB,
          neededMB: snap.ramMB,
        };
      }
    }

    const nowIso = new Date(nowMs).toISOString();
    const quotedMinor = Number.isFinite(Number(reqRec.quotedPrice)) ? Math.round(Number(reqRec.quotedPrice) * 100) : 0;
    const historyNote = cleanOverride.length >= 10 && usedMB + snap.ramMB > cap.sellableMB
      ? `Created with capacity override: ${cleanOverride}`
      : "Server record created";

    const server = {
      id: nextServerId(servers),
      customerId,
      requestReference: reqRec.reference,
      planId: snap.planId,
      planName: snap.planName,
      ramMB: snap.ramMB,
      diskGB: snap.diskGB,
      vcores: snap.vcores,
      software: String(reqRec.software || "").trim(),
      softwareVersion: String(reqRec.version || "").trim(),
      serverName: String(reqRec.serverName || "").trim(),
      panelServerId,
      address,
      status: "active",
      periodStart: todayYmd,
      renewsOn,
      quotedMinor,
      currency: reqRec.currency || "NPR",
      terminatedOn: null,
      version: 1,
      history: [{ at: nowIso, by: actorId, from: null, to: "active", note: historyNote }],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    servers.push(server);
    await writeStaffAtomic(servers, serversFile);
    return {
      ok: true,
      idempotent: false,
      server,
      capacityOverridden: usedMB + snap.ramMB > cap.sellableMB,
    };
  });
}

async function updateServer(
  id,
  { status, renewsOn, panelServerId, address, note, expectedVersion, actorId, nowMs = Date.now(), serversFile = DEFAULT_SERVERS_FILE } = {}
) {
  return withFileLock(serversFile, async () => {
    const servers = readServersSync(serversFile);
    const idx = servers.findIndex((s) => s && s.id === id);
    if (idx === -1) {
      return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Server not found." };
    }
    const cur = servers[idx];
    if (cur.version !== expectedVersion) {
      return { ok: false, statusCode: 409, code: "CONFLICT", message: "This server changed. Reload." };
    }

    const next = { ...cur, history: [...(cur.history || [])] };
    const changedFields = [];
    const fromStatus = cur.status;
    let toStatus = fromStatus;

    if (status !== undefined && status !== null && status !== "" && status !== fromStatus) {
      const allowed = SERVER_TRANSITIONS[fromStatus];
      if (!allowed || !allowed.has(status)) {
        return {
          ok: false,
          statusCode: 400,
          code: "TRANSITION_NOT_ALLOWED",
          message: `Cannot move server from ${fromStatus} to ${status}.`,
        };
      }
      toStatus = status;
      next.status = toStatus;
      changedFields.push("status");
      if (toStatus === "terminated") {
        next.terminatedOn = todayKathmandu(nowMs);
      }
    }

    if (renewsOn !== undefined) {
      const cleanDate = typeof renewsOn === "string" ? renewsOn.trim() : "";
      if (!isValidYmd(cleanDate)) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "renewsOn must be YYYY-MM-DD." };
      }
      if (cleanDate !== cur.renewsOn) {
        next.renewsOn = cleanDate;
        changedFields.push("renewsOn");
      }
    }

    if (panelServerId !== undefined) {
      const cleanPid = typeof panelServerId === "string" ? panelServerId.trim() : "";
      if (cleanPid.length > 64) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "panelServerId max 64 characters." };
      }
      if (cleanPid !== cur.panelServerId) {
        next.panelServerId = cleanPid;
        changedFields.push("panelServerId");
      }
    }

    if (address !== undefined) {
      const cleanAddr = typeof address === "string" ? address.trim() : "";
      if (cleanAddr.length > 120) {
        return { ok: false, statusCode: 400, code: "VALIDATION", message: "address max 120 characters." };
      }
      if (cleanAddr !== cur.address) {
        next.address = cleanAddr;
        changedFields.push("address");
      }
    }

    const cleanNote = typeof note === "string" ? note.trim() : "";
    if (cleanNote.length > 500) {
      return { ok: false, statusCode: 400, code: "VALIDATION", message: "Note max 500 characters." };
    }

    const nowIso = new Date(nowMs).toISOString();
    if (toStatus !== fromStatus || cleanNote || changedFields.length > 0) {
      next.history.push({
        at: nowIso,
        by: actorId,
        from: fromStatus,
        to: toStatus,
        note: cleanNote,
      });
    }
    next.version = cur.version + 1;
    next.updatedAt = nowIso;
    servers[idx] = next;
    await writeStaffAtomic(servers, serversFile);
    return { ok: true, server: next, changedFields };
  });
}

async function applyRenewalPayment(
  serverId,
  { reactivateServer = false, actorId, nowMs = Date.now(), serversFile = DEFAULT_SERVERS_FILE } = {}
) {
  return withFileLock(serversFile, async () => {
    const servers = readServersSync(serversFile);
    const idx = servers.findIndex((s) => s && s.id === serverId);
    if (idx === -1) {
      return { ok: false, statusCode: 404, code: "NOT_FOUND", message: "Server not found." };
    }
    const cur = servers[idx];
    if (cur.status === "terminated") {
      return { ok: false, statusCode: 400, code: "TERMINATED", message: "Cannot renew a terminated server." };
    }

    const nextRenewsOn = addMonthsClamped(cur.renewsOn, 1);
    const nextStatus = cur.status === "suspended" && reactivateServer === true ? "active" : cur.status;
    const nowIso = new Date(nowMs).toISOString();

    const next = {
      ...cur,
      renewsOn: nextRenewsOn,
      status: nextStatus,
      version: cur.version + 1,
      updatedAt: nowIso,
      history: [
        ...(cur.history || []),
        {
          at: nowIso,
          by: actorId,
          from: cur.status,
          to: nextStatus,
          note: `Renewal payment recorded; renewsOn advanced to ${nextRenewsOn}`,
        },
      ],
    };
    servers[idx] = next;
    await writeStaffAtomic(servers, serversFile);
    return { ok: true, server: next };
  });
}

module.exports = {
  DEFAULT_SERVERS_FILE,
  DEFAULT_CAPACITY_FILE,
  DEFAULT_PLANS_FILE,
  DEFAULT_SELLABLE_MB,
  SERVER_TRANSITIONS,
  readServersSync,
  readCapacitySync,
  writeCapacity,
  computeUsedRamMB,
  computeRenewalFlags,
  summarizeRenewals,
  createServerForRequest,
  updateServer,
  applyRenewalPayment,
};

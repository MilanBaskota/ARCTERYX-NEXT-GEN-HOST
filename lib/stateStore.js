const fs = require("fs");
const path = require("path");
const { writeStaffAtomic } = require("./staff");

const fileLocks = new Map();

function withFileLock(filePath, fn) {
  const key = path.resolve(filePath);
  const prev = fileLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  fileLocks.set(key, next.catch(() => {}));
  return next;
}

function readJsonlSafe(jsonlFile) {
  if (!fs.existsSync(jsonlFile)) return { records: [], corruptCount: 0 };
  const raw = fs.readFileSync(jsonlFile, "utf8");
  const records = [];
  let corruptCount = 0;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && typeof obj === "object" && obj.reference) {
        records.push(obj);
      } else {
        corruptCount += 1;
      }
    } catch {
      corruptCount += 1;
    }
  }

  return { records, corruptCount };
}

function readStateMapSync(stateFile) {
  if (!fs.existsSync(stateFile)) return {};
  const raw = fs.readFileSync(stateFile, "utf8").trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
}

function createStateStore({
  file,
  transitions,
  initialStatus = "new",
  blockedStatuses = null,
  conflictMessage = "This item changed. Reload.",
  itemLabel = "item",
}) {
  function getState(stateMap, reference) {
    const entry = stateMap && stateMap[reference];
    if (!entry || typeof entry !== "object") {
      return {
        status: initialStatus,
        updatedAt: null,
        version: 0,
        history: [],
        notes: [],
      };
    }
    return {
      status: entry.status || initialStatus,
      updatedAt: entry.updatedAt || null,
      version: Number.isInteger(entry.version) ? entry.version : 0,
      history: Array.isArray(entry.history) ? entry.history : [],
      notes: Array.isArray(entry.notes) ? entry.notes : [],
    };
  }

  function validateTransition(fromStatus, toStatus) {
    if (blockedStatuses && blockedStatuses.has(toStatus)) {
      return {
        ok: false,
        code: "TRANSITION_NOT_ALLOWED",
        message: blockedStatuses.get(toStatus),
      };
    }
    const allowed = transitions[fromStatus];
    if (!allowed || !allowed.has(toStatus)) {
      return {
        ok: false,
        code: "TRANSITION_NOT_ALLOWED",
        message: `Cannot move ${itemLabel} from ${fromStatus} to ${toStatus}.`,
      };
    }
    return { ok: true };
  }

  async function updateState(reference, { status, note, expectedVersion, actorId }, targetFile = file) {
    return withFileLock(targetFile, async () => {
      const map = readStateMapSync(targetFile);
      const current = getState(map, reference);

      if (current.version !== expectedVersion) {
        return {
          ok: false,
          statusCode: 409,
          code: "CONFLICT",
          message: conflictMessage,
        };
      }

      const fromStatus = current.status;
      let nextStatus = fromStatus;
      if (status !== undefined && status !== null && status !== "") {
        if (status !== fromStatus) {
          const check = validateTransition(fromStatus, status);
          if (!check.ok) {
            return {
              ok: false,
              statusCode: 400,
              code: check.code,
              message: check.message,
            };
          }
          nextStatus = status;
        }
      }

      const nowIso = new Date().toISOString();
      const nextHistory = [...current.history];
      const nextNotes = [...current.notes];

      const cleanNote = typeof note === "string" ? note.trim() : "";
      if (nextStatus !== fromStatus || cleanNote) {
        nextHistory.push({
          at: nowIso,
          by: actorId,
          from: fromStatus,
          to: nextStatus,
          note: cleanNote,
        });
      }
      if (cleanNote) {
        nextNotes.push({
          at: nowIso,
          by: actorId,
          text: cleanNote,
        });
      }

      const updatedEntry = {
        status: nextStatus,
        updatedAt: nowIso,
        version: current.version + 1,
        history: nextHistory,
        notes: nextNotes,
      };

      map[reference] = updatedEntry;
      await writeStaffAtomic(map, targetFile);

      return {
        ok: true,
        state: updatedEntry,
        changedFields: [
          ...(nextStatus !== fromStatus ? ["status"] : []),
          ...(cleanNote ? ["note"] : []),
        ],
      };
    });
  }

  return {
    file,
    transitions,
    initialStatus,
    readMapSync: (targetFile = file) => readStateMapSync(targetFile),
    getState,
    validateTransition,
    updateState,
  };
}

module.exports = {
  withFileLock,
  readJsonlSafe,
  readStateMapSync,
  createStateStore,
};

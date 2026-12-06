const fs = require("fs");
const path = require("path");
const { writeStaffAtomic } = require("./staff");

const DEFAULT_TEMPLATES_FILE = path.join(__dirname, "..", "data", "private", "reply-templates.json");
const ALLOWED_PLACEHOLDERS = new Set(["name", "reference", "plan", "price", "currency", "category"]);

const DEFAULT_TEMPLATES = [
  {
    id: "first-reply",
    title: "First reply",
    body: "Hi {{name}}, thanks for your server request ({{reference}}) for the {{plan}} plan ({{currency}} {{price}}/month). We are reviewing it now and will follow up shortly.",
  },
  {
    id: "need-more-info",
    title: "Need more information",
    body: "Hi {{name}}, regarding your request {{reference}} for {{plan}}, could you share a few more details about your setup or preferred contact details?",
  },
  {
    id: "payment-instructions",
    title: "Payment instructions",
    body: "[owner: write your payment instructions here]",
  },
  {
    id: "server-ready",
    title: "Server ready",
    body: "Hi {{name}}, your {{plan}} server for request {{reference}} is ready. Please check your panel credentials and reply if you need help connecting.",
  },
  {
    id: "renewal-reminder",
    title: "Renewal reminder",
    body: "Hi {{name}}, this is a reminder for your {{plan}} server ({{reference}}) at {{currency}} {{price}}/month. Let us know when you are ready to renew.",
  },
  {
    id: "cannot-serve",
    title: "Cannot serve",
    body: "Hi {{name}}, thank you for your request {{reference}} for {{plan}}. Unfortunately we are unable to fulfil this request right now.",
  },
  {
    id: "contact-reply",
    title: "Contact reply",
    body: "Hi {{name}}, thank you for contacting ARCTERYX regarding {{category}} ({{reference}}). Here is our response to your message:",
  },
  {
    id: "abuse-report-received",
    title: "Abuse report received",
    body: "Hi {{name}}, we have received your abuse report ({{reference}}) under {{category}} and our team is reviewing it now.",
  },
];

let templatesWriteQueue = Promise.resolve();

function withTemplatesLock(fn) {
  const next = templatesWriteQueue.then(fn, fn);
  templatesWriteQueue = next.catch(() => {});
  return next;
}

function readTemplatesSync(templatesFile = DEFAULT_TEMPLATES_FILE) {
  if (!fs.existsSync(templatesFile)) {
    return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
  }
  const raw = fs.readFileSync(templatesFile, "utf8").trim();
  if (!raw) return DEFAULT_TEMPLATES.map((t) => ({ ...t }));
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : DEFAULT_TEMPLATES.map((t) => ({ ...t }));
}

function findUnknownPlaceholders(text) {
  const unknown = [];
  const re = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    if (!ALLOWED_PLACEHOLDERS.has(match[1])) {
      unknown.push(match[1]);
    }
  }
  return unknown;
}

function validateTemplates(list) {
  if (!Array.isArray(list)) {
    return { ok: false, message: "Templates must be an array.", fields: { templates: "Expected an array." } };
  }
  if (list.length > 20) {
    return { ok: false, message: "At most 20 templates are allowed.", fields: { templates: "Maximum 20 templates." } };
  }

  const seenIds = new Set();
  const clean = [];
  const fields = {};

  list.forEach((item, idx) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      fields[`templates[${idx}]`] = "Template must be an object.";
      return;
    }
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const body = typeof item.body === "string" ? item.body.trim() : "";

    if (!/^[a-z0-9-]{1,50}$/.test(id)) {
      fields[`templates[${idx}].id`] = "Template id must be 1-50 lowercase letters, numbers, or hyphens.";
    } else if (seenIds.has(id)) {
      fields[`templates[${idx}].id`] = "Duplicate template id.";
    } else {
      seenIds.add(id);
    }

    if (title.length < 1 || title.length > 80) {
      fields[`templates[${idx}].title`] = "Title must be 1-80 characters.";
    }

    if (body.length < 1 || body.length > 2000) {
      fields[`templates[${idx}].body`] = "Body must be 1-2000 characters.";
    } else {
      const unknown = findUnknownPlaceholders(body);
      if (unknown.length > 0) {
        fields[`templates[${idx}].body`] = "Template contains unknown placeholder(s).";
      }
    }

    clean.push({ id, title, body });
  });

  if (Object.keys(fields).length > 0) {
    return { ok: false, message: "Please fix the highlighted template fields.", fields };
  }

  return { ok: true, data: clean };
}

async function saveTemplates(list, templatesFile = DEFAULT_TEMPLATES_FILE) {
  return withTemplatesLock(async () => {
    await writeStaffAtomic(list, templatesFile);
    return list;
  });
}

module.exports = {
  DEFAULT_TEMPLATES_FILE,
  ALLOWED_PLACEHOLDERS,
  DEFAULT_TEMPLATES,
  readTemplatesSync,
  validateTemplates,
  saveTemplates,
};

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const express = require("express");
const cookieParser = require("cookie-parser");

const { writeStaff, hashPassword, createStaffRecord } = require("../lib/staff");
const { createAdminAuthRouter } = require("../lib/adminAuthRoute");
const { createAdminPopupsRouter, safeDeleteUpload } = require("../lib/adminPopupsRoute");
const { requireAdminSession } = require("../lib/adminSession");
const { PUBLIC_COLLECTION_SERIALIZERS, serializeActivePopups } = require("../lib/publicData");

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function extractCookieValue(res, name) {
  const cookies = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const raw of cookies) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq !== -1 && pair.slice(0, eq).trim() === name) return pair.slice(eq + 1).trim();
  }
  return null;
}

async function run() {
  process.env.NODE_ENV = "development";
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arcteryx-popups-"));
  const staffFile = path.join(tmpDir, "staff.json");
  const auditFile = path.join(tmpDir, "audit.jsonl");
  const popupsFile = path.join(tmpDir, "popups.json");
  const uploadsDir = path.join(tmpDir, "uploads", "popups");
  const dataDir = path.join(tmpDir, "data");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "announcements.json"), "[]", "utf8");
  fs.writeFileSync(path.join(dataDir, "plans.json"), "[]", "utf8");
  fs.writeFileSync(popupsFile, "[]", "utf8");

  const ownerEmail = "owner@arcteryx.test";
  const ownerPass = "OwnerPass-123456!";
  await writeStaff([createStaffRecord({ email: ownerEmail, passwordHash: await hashPassword(ownerPass), role: "owner" })], staffFile);

  const app = express();
  app.use(cookieParser());
  app.use("/api/admin/auth", createAdminAuthRouter({ isProd: false, staffFile, auditFile }));
  app.use("/api/admin/popups", requireAdminSession({ staffFile }), createAdminPopupsRouter({
    isProd: false,
    popupsFile,
    dataDir,
    uploadsDir,
    auditFile,
  }));

  const { server, baseUrl } = await startServer(app);
  const results = [];

  try {
    const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl },
      body: JSON.stringify({ email: ownerEmail, password: ownerPass }),
    });
    assert.strictEqual(loginRes.status, 200);
    const cookie = `arcteryx_admin=${extractCookieValue(loginRes, "arcteryx_admin")}`;

    // 1. Upload valid PNG (magic bytes)
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    const fdValid = new FormData();
    fdValid.append("image", new Blob([pngBytes], { type: "image/png" }), "banner.png");
    const upOk = await fetch(`${baseUrl}/api/admin/popups/upload`, {
      method: "POST",
      headers: { Origin: baseUrl, Cookie: cookie },
      body: fdValid,
    });
    assert.strictEqual(upOk.status, 201);
    const upOkJson = await upOk.json();
    assert.ok(upOkJson.url.startsWith("/uploads/popups/") && upOkJson.url.endsWith(".png"));
    const savedFilename = path.basename(upOkJson.url);
    assert.strictEqual(fs.existsSync(path.join(uploadsDir, savedFilename)), true);
    results.push("PASS: valid PNG magic-byte upload succeeds and stores random filename");

    // 2. Reject SVG / spoofed extension (.jpg containing SVG) / oversize (>300 KB)
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const fdSpoof = new FormData();
    fdSpoof.append("image", new Blob([svgBytes], { type: "image/jpeg" }), "evil.jpg");
    const upSpoof = await fetch(`${baseUrl}/api/admin/popups/upload`, {
      method: "POST",
      headers: { Origin: baseUrl, Cookie: cookie },
      body: fdSpoof,
    });
    assert.strictEqual(upSpoof.status, 400);
    assert.strictEqual((await upSpoof.json()).error.code, "INVALID_IMAGE_TYPE");

    const bigBuf = Buffer.concat([pngBytes, Buffer.alloc(310 * 1024)]);
    const fdBig = new FormData();
    fdBig.append("image", new Blob([bigBuf], { type: "image/png" }), "huge.png");
    const upBig = await fetch(`${baseUrl}/api/admin/popups/upload`, {
      method: "POST",
      headers: { Origin: baseUrl, Cookie: cookie },
      body: fdBig,
    });
    assert.strictEqual(upBig.status, 413);
    results.push("PASS: spoofed SVG/extension and >300 KB image uploads rejected");

    // 3. Path traversal guard on safeDeleteUpload
    const sentinel = path.join(tmpDir, "sentinel.txt");
    fs.writeFileSync(sentinel, "keep", "utf8");
    await safeDeleteUpload("/uploads/popups/../../sentinel.txt", uploadsDir);
    assert.strictEqual(fs.existsSync(sentinel), true, "Path traversal must never delete outside uploadsDir");
    results.push("PASS: path traversal on image deletion is blocked");

    // 4. Reject javascript: CTA link; create, reorder, and delete popup (cleaning up uploaded file)
    const badLink = await fetch(`${baseUrl}/api/admin/popups`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie },
      body: JSON.stringify({ internalName: "Bad", source: "custom", title: "Hi", ctaLink: "javascript:alert(1)" }),
    });
    assert.strictEqual(badLink.status, 400);

    const p1 = await (await fetch(`${baseUrl}/api/admin/popups`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie },
      body: JSON.stringify({
        internalName: "Launch",
        enabled: true,
        source: "custom",
        title: "Launch Offer",
        message: "Welcome!",
        image: upOkJson.url,
        ctaLabel: "Plans",
        ctaLink: "/plans.html",
        frequency: "oncePerDay",
      }),
    })).json();
    assert.strictEqual(p1.ok, true);

    const p2 = await (await fetch(`${baseUrl}/api/admin/popups`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie },
      body: JSON.stringify({
        internalName: "Second",
        enabled: false,
        source: "custom",
        title: "Hidden",
        message: "Disabled",
      }),
    })).json();
    assert.strictEqual(p2.ok, true);

    // Public serializer returns only enabled + in-schedule popups
    const popupsRaw = JSON.parse(fs.readFileSync(popupsFile, "utf8"));
    const pub = serializeActivePopups(popupsRaw, Date.now(), "Asia/Kathmandu");
    assert.strictEqual(pub.length, 1);
    assert.strictEqual(pub[0].id, p1.item.id);

    // Delete p1 -> removes uploaded image file too
    const delRes = await fetch(`${baseUrl}/api/admin/popups/${p1.item.id}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Origin: baseUrl, Cookie: cookie },
      body: "{}",
    });
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(fs.existsSync(path.join(uploadsDir, savedFilename)), false);
    results.push("PASS: popup CRUD, javascript: rejection, schedule filter, and image cleanup on delete");

    // 5. FAQ draft filtering & order sorting
    const pubFaq = PUBLIC_COLLECTION_SERIALIZERS.faq([
      { id: "b", category: "General", question: "Second?", answer: "B", order: 2, published: true },
      { id: "draft", category: "General", question: "Draft?", answer: "D", order: 0, published: false },
      { id: "a", category: "General", question: "First?", answer: "A", order: 1, published: true },
    ]);
    assert.strictEqual(pubFaq.length, 2);
    assert.strictEqual(pubFaq[0].id, "a");
    assert.strictEqual(pubFaq[1].id, "b");
    results.push("PASS: FAQ public serializer excludes drafts and sorts by order");

    console.log(results.join("\n"));
    console.log(`\nAll ${results.length} admin popups & FAQ tests passed.`);
  } finally {
    await new Promise((res) => server.close(res));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});

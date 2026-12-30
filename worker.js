// switchflow Worker, Cloudflare Worker (free plan).
//  1) AI proxy: keeps your BigModel.io API key secret and only answers signed-in switchflow users.
//  2) M-Pesa (PayHero): sells Business (KES 500 a year). The customer gets an M-Pesa PIN prompt, and the money goes
//     to the Paybill or Till registered as your PayHero channel. This Worker unlocks the plan in Firestore
//     (users/{uid}/meta/subscription) only after PayHero confirms the payment.
//     Routes: POST /payhero/initiate, POST /payhero/status, POST /payhero/callback.
//
// Secrets/variables (set in the Cloudflare dashboard, NOT in this file):
//   BIGMODEL_API_KEY          (secret, required for AI) - API key from bigmodel.io
//   BIGMODEL_API_BASE         (optional, defaults to "https://bigmodel.io/v1")
//   MODEL                     (optional, defaults to "glm-5.3")
//   MODELS                    (optional, comma-separated list tried in order if one fails or is rate limited)
//   EXTRA_ORIGINS             (optional, comma-separated site addresses allowed to use the AI, e.g. https://mysite.com)
//   FIREBASE_SERVICE_ACCOUNT  (secret, required for billing) - the full service-account JSON from Firebase > Project settings > Service accounts
//   PAYHERO_USERNAME          (secret) your PayHero API username
//   PAYHERO_PASSWORD          (secret) your PayHero API password
//   PAYHERO_CHANNEL_ID        (text) the ID of your M-Pesa Paybill or Till channel in PayHero

const PROJECT_ID = "jgn-263"; // your Firebase project id
const ALLOWED_ORIGINS = [
  "https://jgn-263.web.app",
  "https://jgn-263.firebaseapp.com",
];
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DEFAULT_BIGMODEL_BASE = "https://bigmodel.io/v1";

// ---------- verify the Firebase login token ----------
let jwks = null, jwksAt = 0;
async function getKeys() {
  if (jwks && Date.now() - jwksAt < 3600e3) return jwks;
  const r = await fetch(JWKS_URL);
  if (!r.ok) throw new Error("Could not load Google keys");
  jwks = (await r.json()).keys;
  jwksAt = Date.now();
  return jwks;
}
const b64urlToBytes = (s) => {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const bytesToB64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const strToB64url = (s) => bytesToB64url(new TextEncoder().encode(s));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

export async function verifyFirebaseToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed token");
  const header = decodeJson(parts[0]);
  const payload = decodeJson(parts[1]);
  if (header.alg !== "RS256") throw new Error("Bad algorithm");
  const jwk = (await getKeys()).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("Unknown key");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("Bad signature");
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== PROJECT_ID || payload.iss !== "https://securetoken.google.com/" + PROJECT_ID) throw new Error("Wrong project");
  if (!payload.sub || payload.exp < now || payload.iat > now + 300) throw new Error("Expired token");
  return payload;
}

// ---------- prompt ----------
function systemPrompt(context) {
  const pending = (context.pending || []).slice(0, 80).map((t) => `- [${t.term === "long" ? "long" : "short"}] ${String(t.name).slice(0, 200)}`).join("\n");
  const done = (context.done || []).slice(0, 25).map((n) => `- ${String(n).slice(0, 200)}`).join("\n");
  return [
    "You are the assistant inside switchflow, a personal task manager. Be friendly, clear and concise. Use simple markdown (bold, short lists).",
    "You can answer any general question, help the user plan and prioritise, and MANAGE their task list.",
    "To change the list, END your reply with exactly one block of valid JSON (no code fences):",
    '<actions>[{"type":"add","name":"Buy milk","term":"short"},{"type":"complete","name":"Pay rent"},{"type":"move","name":"Learn Spanish","term":"long"},{"type":"reopen","name":"Old task"},{"type":"delete","name":"Another task"}]</actions>',
    "Rules:",
    '- add: a NEW task. term "short" = something to do within about a week; "long" = a goal or project taking weeks, months or longer.',
    "- complete, reopen, move and delete refer to EXISTING tasks: copy the name exactly as it appears in the lists below.",
    "- Use delete only when the user clearly asks to remove or delete something.",
    "- Only include the block when the user clearly wants a change. Never mention the block itself. Never claim you changed something unless it is in the block.",
    "- If you are not sure which task they mean, ask a short question instead of guessing.",
    `Current date/time for the user: ${String(context.today || new Date().toString()).slice(0, 80)}`,
    `The user has ${Number(context.completedCount) || 0} completed tasks. Pending tasks:`,
    pending || "(none)",
    "Recently completed tasks:",
    done || "(none)",
  ].join("\n");
}

// ---------- BigModel.io helpers ----------
function toChatMessages(messages, context) {
  const out = [{ role: "system", content: systemPrompt(context || {}) }];
  for (const m of messages) {
    const role = m.role === "assistant" ? "assistant" : "user";
    if (out[out.length - 1].role === role) out[out.length - 1].content += "\n\n" + m.content;
    else out.push({ role, content: m.content });
  }
  return out;
}

function extractAssistantText(j) {
  const msg = j && j.choices && j.choices[0] && j.choices[0].message;
  if (!msg) return "";
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content.map((part) => (typeof part === "string" ? part : (part && part.text) || "")).join("");
  }
  return "";
}

function extractDeltaText(j) {
  const delta = j && j.choices && j.choices[0] && j.choices[0].delta;
  if (!delta) return "";
  if (typeof delta.content === "string") return delta.content;
  if (Array.isArray(delta.content)) {
    return delta.content.map((part) => (typeof part === "string" ? part : (part && part.text) || "")).join("");
  }
  return "";
}

// Normalize BigModel.io's SSE chunks into the OpenAI-style delta stream expected by the client.
function bigModelToOpenAIStream(body) {
  const dec = new TextDecoder(), enc = new TextEncoder();
  let buf = "";
  const send = (c, obj) => c.enqueue(enc.encode("data: " + JSON.stringify(obj) + "\n\n"));
  const handle = (c, line) => {
    const l = line.trim();
    if (!l.startsWith("data:")) return;
    const payload = l.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let j; try { j = JSON.parse(payload); } catch (e) { return; }
    if (j.error) return send(c, { error: { message: j.error.message || "BigModel.io returned an error." } });
    const t = extractDeltaText(j);
    if (t) send(c, { choices: [{ delta: { content: t } }] });
  };
  return body.pipeThrough(new TransformStream({
    transform(chunk, c) {
      buf += dec.decode(chunk, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop();
      lines.forEach((l) => handle(c, l));
    },
    flush(c) {
      if (buf) handle(c, buf);
      c.enqueue(enc.encode("data: [DONE]\n\n"));
    },
  }));
}

let saToken = null, saTokenExp = 0;
async function googleAccessToken(env) {
  if (saToken && Date.now() < saTokenExp - 60e3) return saToken;
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const head = strToB64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = strToB64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/datastore", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const pem = String(sa.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim));
  const jwt = head + "." + claim + "." + bytesToB64url(new Uint8Array(sig));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + jwt,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error("Google token error: " + (j.error_description || j.error || r.status));
  saToken = j.access_token;
  saTokenExp = Date.now() + (j.expires_in || 3600) * 1000;
  return saToken;
}

const subDocUrl = (uid) => `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/users/${uid}/meta/subscription`;
const fsStr = (v) => ({ stringValue: String(v == null ? "" : v) });
const fsTime = (iso) => ({ timestampValue: new Date(iso).toISOString() });

async function writeSubscription(env, uid, fields) {
  const token = await googleAccessToken(env);
  const mask = Object.keys(fields).map((f) => "updateMask.fieldPaths=" + encodeURIComponent(f)).join("&");
  const r = await fetch(subDocUrl(uid) + "?" + mask, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!r.ok) throw new Error("Firestore write failed: " + r.status + " " + (await r.text()));
}
async function currentSub(env, uid) {
  const token = await googleAccessToken(env);
  const r = await fetch(subDocUrl(uid), { headers: { Authorization: "Bearer " + token } });
  if (r.status === 404) return {};
  if (!r.ok) throw new Error("Firestore read failed: " + r.status);
  return (await r.json()).fields || {};
}

// ---------- per-minute limit (rapid-fire guard; the daily limit still applies) ----------
async function withinBurst(env, uid) {
  const minute = Math.floor(Date.now() / 60000);
  const root = `projects/${PROJECT_ID}/databases/(default)/documents`;
  const r = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
    method: "POST",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [{ transform: {
      document: `${root}/aiBurst/${uid}_${minute}`,
      fieldTransforms: [{ fieldPath: "count", increment: { integerValue: "1" } }],
    } }] }),
  });
  if (!r.ok) throw new Error("Burst count failed: " + r.status);
  const count = Number((await r.json()).writeResults[0].transformResults[0].integerValue);
  return count <= 10;
}

// ---------- daily AI limit ----------
async function withinAiLimit(env, uid) {
  const cur = await currentSub(env, uid);
  const status = cur.status?.stringValue;
  const end = Date.parse(cur.currentPeriodEnd?.timestampValue || "");
  const live = ["active", "trialing", "past_due"].includes(status) || (status === "canceled" && end > Date.now());
  const limit = live ? 200 : 20;                                    // Business: 200 a day. Basic: 20 a day.

  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" });
  const root = `projects/${PROJECT_ID}/databases/(default)/documents`;
  const r = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
    method: "POST",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [{ transform: {
      document: `${root}/aiUsage/${uid}_${day}`,
      fieldTransforms: [{ fieldPath: "count", increment: { integerValue: "1" } }],
    } }] }),
  });
  if (!r.ok) throw new Error("Usage count failed: " + r.status);
  const count = Number((await r.json()).writeResults[0].transformResults[0].integerValue);
  return count <= limit;
}

// =====================================================================
// PAYHERO  ->  Business (KES 500 a year, one payment covers one year)
// PayHero sends an M-Pesa PIN prompt. The money goes to the Paybill or Till you registered as a PayHero channel.
// The plan unlocks only after PayHero confirms the payment.
// =====================================================================
const PAYHERO_AMOUNT = 500;
const YEAR_MS = 365 * 864e5;
const PAYHERO_API = "https://backend.payhero.co.ke/api/v2";
const REF_RE = /^sf-[a-f0-9]{32}$/;
const PAYREF_RE = /^[A-Za-z0-9-]{4,80}$/;
const fsRoot = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

const payheroConfigured = (env) => !!(env.PAYHERO_USERNAME && env.PAYHERO_PASSWORD && env.PAYHERO_CHANNEL_ID && env.FIREBASE_SERVICE_ACCOUNT);
const payheroAuth = (env) => "Basic " + btoa(env.PAYHERO_USERNAME + ":" + env.PAYHERO_PASSWORD);

// 0712 345 678, +254 712 345 678 and 254712345678 all become 0712345678
function normalisePhone(input) {
  const d = String(input || "").replace(/\D/g, "");
  if (/^(7|1)\d{8}$/.test(d)) return "0" + d;
  if (/^0(7|1)\d{8}$/.test(d)) return d;
  if (/^254(7|1)\d{8}$/.test(d)) return "0" + d.slice(3);
  return null;
}

// Firestore REST helpers (service account)
async function fsGet(env, path) {
  const r = await fetch(`${fsRoot}/${path}`, { headers: { Authorization: "Bearer " + (await googleAccessToken(env)) } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Firestore read failed: " + r.status);
  return (await r.json()).fields || {};
}
// Returns false when mustBeNew is set and the document already exists
async function fsSet(env, path, fields, mustBeNew = false) {
  const r = await fetch(`${fsRoot}/${path}${mustBeNew ? "?currentDocument.exists=false" : ""}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (r.ok) return true;
  const text = await r.text();
  if (mustBeNew && /ALREADY_EXISTS|FAILED_PRECONDITION/.test(text)) return false;
  throw new Error("Firestore write failed: " + r.status + " " + text);
}
// Changes only the listed fields, leaving the rest of the document alone
async function fsPatch(env, path, fields) {
  const mask = Object.keys(fields).map((f) => "updateMask.fieldPaths=" + encodeURIComponent(f)).join("&");
  const r = await fetch(`${fsRoot}/${path}?${mask}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
  });
  if (!r.ok) throw new Error("Firestore patch failed: " + r.status);
}
async function fsDelete(env, path) {
  await fetch(`${fsRoot}/${path}`, { method: "DELETE", headers: { Authorization: "Bearer " + (await googleAccessToken(env)) } });
}

// Public directory entry used by "Add contact". Carries an expiry so it stops at the end of the year.
async function writeDirectory(env, email, uid, endIso) {
  const key = String(email || "").trim().toLowerCase();
  if (!key) return;
  const fields = { uid: fsStr(uid), email: fsStr(key), biz: { booleanValue: true }, bizUntil: fsTime(endIso) };
  const mask = Object.keys(fields).map((f) => "updateMask.fieldPaths=" + f).join("&");
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/directory/${encodeURIComponent(key)}?${mask}`;
  const r = await fetch(url, { method: "PATCH", headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "Content-Type": "application/json" }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error("Directory write failed: " + r.status + " " + (await r.text()));
}

// Gives one year of Business, from today or from the end of the current year, whichever is later.
// Each PayHero payment can extend a subscription only once: its claim document is created only if it doesn't exist yet.
async function grantBusiness(env, uid, email, apiRef, payRef) {
  if (!(await fsSet(env, `paymentClaims/${payRef}`, { uid: fsStr(uid), createdAt: fsTime(new Date().toISOString()) }, true))) return "already";
  let endIso;
  try {
    const cur = await currentSub(env, uid);
    const now = Date.now();
    const curEnd = Date.parse(cur.currentPeriodEnd?.timestampValue || "");
    const base = Number.isFinite(curEnd) && curEnd > now ? curEnd : now;
    endIso = new Date(base + YEAR_MS).toISOString();
    await writeSubscription(env, uid, {
      status: fsStr("active"), plan: fsStr("business"), provider: fsStr("payhero"), priceId: fsStr(""),
      payheroReference: fsStr(payRef), manageUrl: fsStr(""), cancelUrl: fsStr(""),
      currentPeriodEnd: fsTime(endIso), updatedAt: fsTime(new Date().toISOString()),
    });
  } catch (e) {
    await fsDelete(env, `paymentClaims/${payRef}`).catch(() => {});   // let the next check try again
    throw e;
  }
  await fsPatch(env, `payRequests/${apiRef}`, { state: fsStr("paid") }).catch((e) => console.error(e));
  try { await writeDirectory(env, email, uid, endIso); } catch (e) { console.error("Directory update failed:", e); }
  return "granted";
}

// Asks PayHero for the real status of one transaction. Only this check can grant access, so a forged callback unlocks nothing.
async function fetchTransaction(env, reference) {
  const r = await fetch(PAYHERO_API + "/transaction-status?reference=" + encodeURIComponent(reference), {
    headers: { Authorization: payheroAuth(env) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("PayHero status failed: " + r.status);
  return j.data || j;
}

// Checks one payment and grants Business if PayHero reports success for the right amount.
// expectUid: the signed-in user asking, or null when PayHero's callback is the caller.
async function processPayment(env, payRef, expectUid) {
  const t = await fetchTransaction(env, payRef);
  const apiRef = String(t.external_reference || t.externalReference || "");
  if (!REF_RE.test(apiRef)) return { state: "unknown" };
  const req = await fsGet(env, `payRequests/${apiRef}`);
  if (!req) return { state: "unknown" };
  const uid = req.uid?.stringValue || "";
  if (expectUid && uid !== expectUid) return { state: "forbidden" };
  const st = String(t.status || "").toUpperCase();
  if (st === "SUCCESS" || st === "COMPLETED" || st === "COMPLETE") {
    if (Number(t.amount) !== PAYHERO_AMOUNT) return { state: "failed", message: "That payment doesn't match a Business plan." };
    await grantBusiness(env, uid, req.email?.stringValue || "", apiRef, payRef);
    return { state: "paid", uid };
  }
  if (st === "FAILED" || st === "CANCELLED" || st === "CANCELED" || st === "REVERSED") {
    return { state: "failed", message: "That payment didn't go through." };
  }
  return { state: "pending", uid };   // QUEUED, PENDING, or still waiting for the PIN
}

// POST /payhero/initiate  (signed-in users)  ->  { ok, apiRef, message }. The PIN prompt goes to the customer's phone.
async function payheroInitiate(request, env, json) {
  if (!payheroConfigured(env)) return json({ error: "Payments aren't set up yet." }, 500);
  let user;
  try { user = await verifyFirebaseToken((request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "")); }
  catch (e) { return json({ error: "Please sign in again." }, 401); }
  if (!user.email) return json({ error: "Your account needs an email address to pay." }, 400);
  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: "Bad JSON" }, 400); }
  const phone = normalisePhone(body.phone);
  if (!phone) return json({ error: "Enter a valid Safaricom number, for example 0712 345 678." }, 400);

  const apiRef = "sf-" + crypto.randomUUID().replace(/-/g, "");   // sf- plus 32 hex characters
  const r = await fetch(PAYHERO_API + "/payments", {
    method: "POST",
    headers: { Authorization: payheroAuth(env), "Content-Type": "application/json" },
    body: JSON.stringify({
      amount: PAYHERO_AMOUNT, phone_number: phone, channel_id: Number(env.PAYHERO_CHANNEL_ID), provider: "m-pesa",
      external_reference: apiRef, callback_url: new URL("/payhero/callback", request.url).href,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false || !j.reference) {
    return json({ error: j.error_message || j.message || "PayHero couldn't send the prompt. Try again." }, 502);
  }
  await fsSet(env, `payRequests/${apiRef}`, {
    uid: fsStr(user.sub), email: fsStr(user.email), state: fsStr("open"), payheroRef: fsStr(String(j.reference)),
    amount: { integerValue: String(PAYHERO_AMOUNT) }, createdAt: fsTime(new Date().toISOString()),
  });
  return json({ ok: true, apiRef, message: "Check your phone and enter your M-Pesa PIN." });
}

// POST /payhero/status  (signed-in users)  ->  { ok, state } after checking the payment with PayHero
async function payheroStatusRoute(request, env, json) {
  if (!payheroConfigured(env)) return json({ error: "Payments aren't set up yet." }, 500);
  let user;
  try { user = await verifyFirebaseToken((request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "")); }
  catch (e) { return json({ error: "Please sign in again." }, 401); }
  let body = {};
  try { body = await request.json(); } catch (e) { return json({ error: "Bad JSON" }, 400); }
  const apiRef = String(body.apiRef || "");
  if (!REF_RE.test(apiRef)) return json({ error: "That payment reference isn't valid." }, 400);
  const req = await fsGet(env, `payRequests/${apiRef}`);
  if (!req) return json({ error: "We couldn't find that payment." }, 404);
  if ((req.uid?.stringValue || "") !== user.sub) return json({ error: "That payment belongs to another account." }, 403);
  if (req.state?.stringValue === "paid") return json({ ok: true, state: "paid" });
  const payRef = req.payheroRef?.stringValue || "";
  if (!PAYREF_RE.test(payRef)) return json({ ok: true, state: "pending" });
  const res = await processPayment(env, payRef, user.sub);
  if (res.state === "forbidden") return json({ error: "That payment belongs to another account." }, 403);
  if (res.state === "unknown") return json({ error: "We couldn't find that payment." }, 404);
  return json({ ok: true, state: res.state, message: res.message || "" });
}

// POST /payhero/callback  (PayHero's servers). The body isn't trusted: only the reference is taken from it,
// then the real status is fetched from PayHero.
async function handlePayheroCallback(request, env) {
  const ack = () => new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
  if (!payheroConfigured(env)) return new Response("Billing is not configured", { status: 500 });
  let b = {};
  try { b = await request.json(); } catch (e) { return ack(); }
  const ref = String(b.reference || b.response?.reference || "");
  if (!PAYREF_RE.test(ref)) return ack();
  try { await processPayment(env, ref, null); return ack(); }
  catch (e) { console.error("PayHero callback error:", e); return new Response("Error", { status: 500 }); }
}

// ---------- worker ----------
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");


    if (path === "/payhero/callback") {
      return request.method === "POST" ? handlePayheroCallback(request, env) : new Response("POST only", { status: 405 });
    }
    const origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED_ORIGINS.concat(String(env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean));
    // Always echo the caller's origin so the browser can read our error messages (the login token is what protects this API).
    const cors = {
      "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : "https://jgn-263.web.app",
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (request.method === "GET") {
        // Setup check: lists what is still missing. Never shows secret values.
        const missingPayhero = ["PAYHERO_USERNAME", "PAYHERO_PASSWORD", "PAYHERO_CHANNEL_ID", "FIREBASE_SERVICE_ACCOUNT"].filter((k) => !env[k]);
        return json({
          ok: true, service: "switchflow-ai",
          payhero: { ready: missingPayhero.length === 0, missing: missingPayhero, callback: new URL("/payhero/callback", request.url).href },
        });
      }
      if (request.method !== "POST") return json({ error: "POST only" }, 405);
      if (!allowed.includes(origin)) return json({ error: "Origin not allowed", your_origin: origin }, 403);
      if (path === "/payhero/initiate") return await payheroInitiate(request, env, json);
      if (path === "/payhero/status") return await payheroStatusRoute(request, env, json);

      const apiKey = env.BIGMODEL_API_KEY || env.ZHIPU_API_KEY;
      if (!apiKey) return json({ error: "Server is missing BIGMODEL_API_KEY" }, 500);

      let user;
      try { user = await verifyFirebaseToken((request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "")); }
      catch (e) { return json({ error: "Not signed in" }, 401); }

      let body;
      try { body = await request.json(); } catch (e) { return json({ error: "Bad JSON" }, 400); }
      const messages = (Array.isArray(body.messages) ? body.messages : [])
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
        .slice(-20).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
      if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "Send at least one user message" }, 400);

      // counted only for valid requests
      if (!(await withinBurst(env, user.sub))) return json({ reply: "You're sending messages too fast. Wait a minute and try again." });
      if (!(await withinAiLimit(env, user.sub))) return json({ reply: "You've reached today's AI limit. It resets at midnight (Nairobi time)." });

      const baseUrl = String(env.BIGMODEL_API_BASE || DEFAULT_BIGMODEL_BASE).replace(/\/+$/, "");
      const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : baseUrl + "/chat/completions";
      const stream = body.stream === true;
      const models = String(env.MODELS || env.MODEL || "glm-5.3,glm-5.3-flash").split(",").map((m) => m.trim()).filter(Boolean);
      const chatMessages = toChatMessages(messages, body.context || {});

      let limited = false, keyProblem = "", lastStatus = 0;
      for (const model of models) {
        try {
          const payload = JSON.stringify({
            model,
            messages: chatMessages,
            temperature: 0.6,
            max_tokens: 4096,
            stream,
          });
          const r = await fetch(endpoint, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": "Bearer " + apiKey,
            },
            body: payload,
          });
          if (r.status === 429) { limited = true; continue; }
          if (!r.ok) {
            const errText = await r.text(); lastStatus = r.status; console.error("BigModel.io", model, r.status, errText);
            if (r.status === 401) keyProblem = "invalid";
            else if (r.status === 403) keyProblem = "denied";
            continue;
          }
          if (stream) {
            return new Response(bigModelToOpenAIStream(r.body), {
              status: 200,
              headers: { ...cors, "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
            });
          }
          const text = extractAssistantText(await r.json()).trim();
          return json({ reply: text || "Sorry, I couldn't come up with an answer. Please try again." });
        } catch (e) { console.error(model, e); }
      }
      if (keyProblem) return json({ reply: keyProblem === "invalid"
        ? "The AI server's BigModel.io API key was rejected. In Cloudflare, check that the secret `BIGMODEL_API_KEY` holds a valid key."
        : "BigModel.io refused the request (permission denied). Check your account balance, plan quota, or key permissions." });
      if (limited) return json({ reply: "The BigModel.io rate or quota limit has been reached for now — try again shortly. I can still add tasks and answer questions about your list." });
      return json({ error: "AI service unavailable", status: lastStatus }, 502);
    } catch (e) {
      console.error(e);
      return json({ error: "Something went wrong" }, 500);
    }
  },
};
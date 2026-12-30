// switchflow billing worker: Google Play purchases from the Android app. Cloudflare Worker, free plan is fine.
// Web payments are handled in worker.js, not here.
//   POST /play/verify            Google Play purchase from the Android app (needs a signed-in user)
//   POST /play/refresh           re-check a Google Play subscription (needs a signed-in user)
//   GET  /                       health check
//
// Settings (Cloudflare dashboard -> Settings -> Variables and Secrets):
//   FIREBASE_SERVICE_ACCOUNT  (secret)  the JSON key of a Firebase service account (Firestore access)
//   PLAY_PACKAGE_NAME         (text)    your Android package name, e.g. com.yourname.switchflow
//   PLAY_SKU                  (text)    optional, defaults to "pro_monthly"
//   PLAY_SERVICE_ACCOUNT      (secret)  optional separate service account for Google Play; defaults to the one above
//   FIREBASE_PROJECT_ID       (text)    optional, defaults to jgn-263
//   EXTRA_ORIGINS             (text)    optional extra site addresses allowed to call /play/*

const DEFAULT_PROJECT = "jgn-263";
const ALLOWED_ORIGINS = ["https://jgn-263.web.app", "https://jgn-263.firebaseapp.com", "http://localhost:5000", "http://localhost:5173"];
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const enc = new TextEncoder(), dec = new TextDecoder();

// ---------- small helpers ----------
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64urlToBytes = (s) => { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
const hexToBytes = (h) => Uint8Array.from(h.match(/.{1,2}/g) || [], (x) => parseInt(x, 16));
const validUid = (u) => typeof u === "string" && /^[A-Za-z0-9_-]{6,128}$/.test(u);

// ---------- Firebase login token (for /play/*) ----------
let jwks = null, jwksAt = 0;
async function getKeys() {
  if (jwks && Date.now() - jwksAt < 3600e3) return jwks;
  const r = await fetch(JWKS_URL); if (!r.ok) throw new Error("keys");
  jwks = (await r.json()).keys; jwksAt = Date.now(); return jwks;
}
export async function verifyFirebaseToken(token, projectId) {
  const parts = String(token || "").split("."); if (parts.length !== 3) throw new Error("malformed");
  const header = JSON.parse(dec.decode(b64urlToBytes(parts[0]))), payload = JSON.parse(dec.decode(b64urlToBytes(parts[1])));
  if (header.alg !== "RS256") throw new Error("alg");
  const jwk = (await getKeys()).find((k) => k.kid === header.kid); if (!jwk) throw new Error("kid");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  if (!(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), enc.encode(parts[0] + "." + parts[1])))) throw new Error("signature");
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId || payload.iss !== "https://securetoken.google.com/" + projectId || !payload.sub || payload.exp < now || payload.iat > now + 300) throw new Error("claims");
  return payload;
}

// ---------- Google service account -> access token ----------
const tokenCache = {};
async function accessToken(saJson, scope) {
  const sa = typeof saJson === "string" ? JSON.parse(saJson) : saJson;
  const c = tokenCache[sa.client_email + scope];
  if (c && c.exp > Date.now() + 60e3) return c.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64url(enc.encode(JSON.stringify({ iss: sa.client_email, scope, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "")), (ch) => ch.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + claim));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + claim + "." + b64url(sig) });
  if (!r.ok) throw new Error("token exchange failed: " + r.status);
  const j = await r.json();
  tokenCache[sa.client_email + scope] = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return j.access_token;
}

// ---------- Firestore REST ----------
const fsVal = (v) => v === null || v === undefined ? { nullValue: null } : v instanceof Date ? { timestampValue: v.toISOString() } : typeof v === "number" ? { integerValue: String(Math.round(v)) } : { stringValue: String(v) };
const docUrl = (pid, uid) => `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents/users/${uid}/meta/subscription`;
export async function writeSubscription(env, uid, sub) {
  const pid = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT;
  const fields = {};
  Object.entries({ ...sub, updatedAt: new Date() }).forEach(([k, v]) => { if (v !== undefined) fields[k] = fsVal(v); });
  const t = await accessToken(env.FIREBASE_SERVICE_ACCOUNT, "https://www.googleapis.com/auth/datastore");
  const r = await fetch(docUrl(pid, uid), { method: "PATCH", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error("firestore write failed: " + r.status + " " + (await r.text()));
}
async function readSubscription(env, uid) {
  const pid = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT;
  const t = await accessToken(env.FIREBASE_SERVICE_ACCOUNT, "https://www.googleapis.com/auth/datastore");
  const r = await fetch(docUrl(pid, uid), { headers: { Authorization: "Bearer " + t } });
  if (r.status === 404) return null; if (!r.ok) throw new Error("firestore read failed: " + r.status);
  const f = (await r.json()).fields || {}; const o = {}; Object.keys(f).forEach((k) => { o[k] = f[k].stringValue ?? f[k].integerValue ?? f[k].timestampValue ?? null; }); return o;
}

// ---------- Google Play ----------
const PLAY_STATUS = { SUBSCRIPTION_STATE_ACTIVE: "active", SUBSCRIPTION_STATE_CANCELED: "canceled", SUBSCRIPTION_STATE_IN_GRACE_PERIOD: "past_due",
  SUBSCRIPTION_STATE_ON_HOLD: "expired", SUBSCRIPTION_STATE_PAUSED: "expired", SUBSCRIPTION_STATE_EXPIRED: "expired", SUBSCRIPTION_STATE_PENDING: "none" };
export function mapPlay(r, token, sku, pkg) {
  const line = (r.lineItems || []).find((l) => !sku || l.productId === sku) || (r.lineItems || [])[0];
  if (!line) return null;
  return { status: PLAY_STATUS[r.subscriptionState] || "none", plan: /business/i.test(line.productId || "") ? "business" : "pro", provider: "play", playToken: token,
    currentPeriodEnd: line.expiryTime ? new Date(line.expiryTime) : null,
    manageUrl: `https://play.google.com/store/account/subscriptions?sku=${encodeURIComponent(line.productId || sku || "")}&package=${encodeURIComponent(pkg || "")}` };
}
async function playVerify(env, token) {
  const pkg = env.PLAY_PACKAGE_NAME, sku = env.PLAY_SKU || "pro_monthly";
  if (!pkg) throw new Error("PLAY_PACKAGE_NAME is not set");
  const t = await accessToken(env.PLAY_SERVICE_ACCOUNT || env.FIREBASE_SERVICE_ACCOUNT, "https://www.googleapis.com/auth/androidpublisher");
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(pkg)}/purchases/`;
  const r = await fetch(base + "subscriptionsv2/tokens/" + encodeURIComponent(token), { headers: { Authorization: "Bearer " + t } });
  if (!r.ok) throw new Error("play verify failed: " + r.status);
  const j = await r.json();
  if (j.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING") {     // Google refunds unacknowledged purchases after 3 days
    await fetch(base + `subscriptions/${encodeURIComponent((j.lineItems || [])[0]?.productId || sku)}/tokens/${encodeURIComponent(token)}:acknowledge`, { method: "POST", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" }, body: "{}" }).catch(() => {});
  }
  return mapPlay(j, token, null, pkg);
}

// ---------- worker ----------
export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get("Origin") || "";
    const allowed = ALLOWED_ORIGINS.concat(String(env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean));
    const cors = { "Access-Control-Allow-Origin": origin || "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Authorization", "Vary": "Origin" };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
      if (request.method === "GET") return json({ ok: true, service: "switchflow-billing" });
      if (request.method !== "POST") return json({ error: "POST only" }, 405);

      if (url.pathname === "/play/verify" || url.pathname === "/play/refresh") {
        if (!allowed.includes(origin)) return json({ error: "Origin not allowed", your_origin: origin }, 403);
        const pid = env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT;
        let uid; try { uid = (await verifyFirebaseToken((request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), pid)).sub; } catch (e) { return json({ error: "Not signed in" }, 401); }
        let token;
        if (url.pathname === "/play/verify") {
          const body = await request.json().catch(() => ({}));
          token = String(body.purchaseToken || ""); if (token.length < 10 || token.length > 2000) return json({ error: "Missing purchase token" }, 400);
        } else {
          const cur = await readSubscription(env, uid);
          if (!cur || cur.provider !== "play" || !cur.playToken) return json({ ok: true, none: true });
          token = cur.playToken;
        }
        const sub = await playVerify(env, token);
        if (!sub) return json({ error: "Purchase not recognised" }, 400);
        await writeSubscription(env, uid, sub);
        return json({ ok: true, status: sub.status });
      }
      return json({ error: "Not found" }, 404);
    } catch (e) { console.error(e); return json({ error: "Something went wrong" }, 500); }
  },
};

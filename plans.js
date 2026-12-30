// Business extras: AI productivity report, deeper analytics, and your own wallpaper.
// Loaded after the main script. The rest of Analytics is shown blurred for Basic users (see index.html).
const BIZ_DAY = 86400000;
const anRest = $("an-rest");
const anBox = document.createElement("div");
anBox.style.cssText = "display:flex;flex-direction:column;gap:14px";
anBox.innerHTML = `<div class="card wide"><h3>AI productivity report</h3><p class="card-sub">Sends your task names and stats to the AI. Notes and passwords are never sent.</p><button type="button" id="ai-report-btn" class="btn primary">Generate report</button><div id="ai-report" style="margin-top:10px;line-height:1.6"></div></div><div id="deep-an" style="display:flex;flex-direction:column;gap:14px"></div>`;
anRest.appendChild(anBox);

function bizStats() {
    const done = allTasksCache.filter(t => t.executed && toMs(t.completedAt)), open = allTasksCache.filter(t => !t.executed), now = Date.now();
    const within = (from, to) => done.filter(t => { const age = now - toMs(t.completedAt); return age >= from * BIZ_DAY && age < to * BIZ_DAY; }).length;
    const weekdays = Array(7).fill(0), hours = Array(6).fill(0);
    done.forEach(t => { const d = new Date(toMs(t.completedAt)); weekdays[d.getDay()]++; hours[Math.floor(d.getHours() / 4)]++; });
    const timed = done.filter(t => toMs(t.createdAt));
    const avgDays = timed.length ? (timed.reduce((s, t) => s + Math.max(0, toMs(t.completedAt) - toMs(t.createdAt)), 0) / timed.length / BIZ_DAY).toFixed(1) : "0";
    const oldest = open.filter(t => toMs(t.createdAt)).sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt)).slice(0, 5).map(t => ({ name: t.name, days: Math.floor((now - toMs(t.createdAt)) / BIZ_DAY) }));
    return { done, open, weekdays, hours, avgDays, oldest, thisWeek: within(0, 7), lastWeek: within(7, 14), month: within(0, 30), stuck: open.filter(t => toMs(t.createdAt) && now - toMs(t.createdAt) > 14 * BIZ_DAY).length };
}
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], HR = ["12–4am", "4–8am", "8–12", "12–4pm", "4–8pm", "8–12pm"];
function renderDeep() {
    const s = bizStats(), diff = s.thisWeek - s.lastWeek;
    const card = (title, body) => `<div class="card wide"><h3>${title}</h3>${body}</div>`;
    const best = (a, names) => s.done.length ? names[a.indexOf(Math.max(...a))] : "—";
    // count finished tasks per day once, so the heatmap doesn't rescan the list for every cell
    const perDay = {}; s.done.forEach(t => { const k = dayStart(toMs(t.completedAt)); perDay[k] = (perDay[k] || 0) + 1; });
    const heat = [...Array(84)].map((_, i) => { const day = dayStart(Date.now() - (83 - i) * BIZ_DAY), n = perDay[day] || 0; return `<i title="${new Date(day).toLocaleDateString()}: ${n}" style="border-radius:3px;background:var(--accent);opacity:${n ? Math.min(1, .3 + n * .2) : .08}"></i>`; }).join("");
    $("deep-an").innerHTML =
        card("Momentum", `<p><b>${s.thisWeek}</b> done in the last 7 days (${diff >= 0 ? "+" : ""}${diff} on the week before) · <b>${s.month}</b> in 30 days</p><p>Average time to finish: <b>${s.avgDays} days</b> · Open over 2 weeks: <b>${s.stuck}</b></p><p>Best day: <b>${best(s.weekdays, WD)}</b> · Best time: <b>${best(s.hours, HR)}</b></p>`) +
        card("12-week heatmap", `<div style="display:grid;grid-template-rows:repeat(7,14px);grid-auto-flow:column;grid-auto-columns:14px;gap:4px;overflow-x:auto">${heat}</div>`) +
        card("By weekday", barChart(WD, [{ name: "Done", color: "var(--accent)", values: s.weekdays }])) +
        card("By time of day", barChart(HR, [{ name: "Done", color: "#ff2e93", values: s.hours }])) +
        card("Waiting longest", s.oldest.map(t => `<p>${escapeHtml(t.name || "")} · ${t.days} days</p>`).join("") || "<p>Nothing waiting.</p>");
}
$("ai-report-btn").onclick = async () => {
    if (!isBusiness()) return;
    const b = $("ai-report-btn"), out = $("ai-report"), uid = auth.currentUser.uid, s = bizStats();
    b.disabled = true; out.textContent = "Analysing…";
    try {
        const prompt = `Write a productivity report from my data. Sections: What's going well, What's slipping, Patterns, 3 actions for next week. Be specific and do not change any tasks. Data: done last 7 days ${s.thisWeek}, week before ${s.lastWeek}, last 30 days ${s.month}, average days to finish ${s.avgDays}, open over 14 days ${s.stuck}, done by weekday Sun-Sat ${s.weekdays.join(",")}, by 4-hour block from midnight ${s.hours.join(",")}.`;
        const r = await fetch(AI_ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + await auth.currentUser.getIdToken() },
            body: JSON.stringify({ messages: [{ role: "user", content: prompt }], context: { today: new Date().toString(), completedCount: s.done.length, pending: s.open.map(t => ({ name: t.name, term: t.term })), done: s.done.slice(-25).map(t => t.name) } }) });
        const j = await r.json();
        if (!r.ok || !j.reply) throw new Error(j.error || "no reply");
        if (auth.currentUser.uid === uid) out.innerHTML = mdToHtml(j.reply.replace(/<actions>[\s\S]*?(<\/actions>|$)/g, ""));
    } catch (e) { out.textContent = "Couldn't create the report. Please try again."; }
    b.disabled = false;
};
const baseAnalytics = renderAnalytics;
renderAnalytics = (force) => { baseAnalytics(force); renderDeep(); };

// ----- wallpaper: your own picture (Business). The gradient wallpapers have been removed. -----
const wallStyle = document.createElement("style");
wallStyle.textContent = `
body.has-wall .card,body.has-wall .sum-card,body.has-wall .sidebar,body.has-wall textarea,body.has-wall .main input:not([type=checkbox]):not([type=range]),body.has-wall li.task,body.has-wall .pane{background:color-mix(in srgb,var(--bg-color) 68%,transparent);backdrop-filter:blur(22px) saturate(1.6);-webkit-backdrop-filter:blur(22px) saturate(1.6)}
body.has-wall .sidebar{border-right:1px solid color-mix(in srgb,var(--text-color) 14%,transparent);box-shadow:8px 0 40px -20px rgba(0,0,0,.45)}
textarea{border-radius:16px!important;line-height:1.65;transition:border-color .2s}
textarea:focus{outline:none;border-color:var(--accent)!important}
#note-body{margin:8px 14px 14px;width:calc(100% - 28px);border:1px solid var(--border)!important;padding:16px}`;
document.head.appendChild(wallStyle);
const wallKey = () => "wallpaper_" + auth.currentUser.uid;
// The account copy lives in users/{uid}/meta/wallpaper so every device shows it; localStorage is only a quick-start cache.
const WALL_MAX = 900000;                                             // Firestore documents must stay under 1 MiB
const wallRef = () => userDoc().collection("meta").doc("wallpaper"); // only points at the current upload
const wallUploads = () => userDoc().collection("uploads");           // private to the owner, one random ID per picture
const WALL_CSS = /^url\("data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+\/]+={0,2}"\)$/;
const safeWall = (w) => (typeof w === "string" && WALL_CSS.test(w) ? w : "");
let wallCloud = null, wallUnsub = null, wallId = "";                 // null = account copy not received yet
const wallStatus = (text) => { const el = $("wall-status"); if (el) el.textContent = text; };
const wallFail = (err) => { console.error("Wallpaper sync error:", err); wallStatus("Sync failed: " + (err.code || err.message)); };
const cacheWall = (w) => { try { w ? localStorage.setItem(wallKey(), w) : localStorage.removeItem(wallKey()); } catch (e) { try { localStorage.removeItem(wallKey()); } catch (e2) {} } };
// data = the new picture as a data URL, or "" to remove it
function pushWall(data) {
    const batch = db.batch(), old = wallId;
    wallId = data ? Array.from(crypto.getRandomValues(new Uint8Array(16)), v => v.toString(16).padStart(2, "0")).join("") : "";
    if (data) batch.set(wallUploads().doc(wallId), { image: data });
    batch.set(wallRef(), { uploadId: wallId, updatedAt: Date.now() });
    if (old) batch.delete(wallUploads().doc(old));
    batch.commit().catch(err => { wallFail(err); showToast("Wallpaper couldn't sync to your other devices."); });
}
function showWall(w) { wallCloud = w; cacheWall(w); applyWall(); }
function watchWall(u) {
    if (wallUnsub) { wallUnsub(); wallUnsub = null; }
    wallCloud = null; wallId = "";
    if (!u) return;
    let first = true;
    wallStatus("Checking your account…");
    wallUnsub = wallRef().onSnapshot({ includeMetadataChanges: true }, async snap => {
        const pending = snap.metadata.hasPendingWrites;
        if (!snap.exists) {
            if (snap.metadata.fromCache || !first) return;
            first = false;
            let old = ""; try { old = safeWall(localStorage.getItem(wallKey())); } catch (e) {}
            wallStatus("No wallpaper saved to your account yet.");
            if (old && old.length <= WALL_MAX) pushWall(old.slice(5, -2));   // wallpaper set before syncing existed
            return;
        }
        first = false;
        const d = snap.data() || {};
        wallId = typeof d.uploadId === "string" ? d.uploadId : "";
        const id = wallId;
        wallStatus(pending ? "Uploading to your account…" : snap.metadata.fromCache ? "Waiting for connection…" : id || d.image ? "Wallpaper saved to your account." : "Wallpaper removed on your account.");
        if (!id) return showWall(safeWall(d.image));                        // d.image: the previous sync format
        try {
            const up = await wallUploads().doc(id).get();
            if (id !== wallId || auth.currentUser !== u || !up.exists) return;
            const w = safeWall(`url("${up.data().image}")`);
            if (w) showWall(w);
        } catch (e) { wallFail(e); }
    }, wallFail);
}
const wallLayer = document.createElement("div");
wallLayer.style.cssText = "position:fixed;inset:0;z-index:-1;pointer-events:none;background-size:cover;background-position:center";
document.body.prepend(wallLayer);
function applyWall() {
    let w = ""; try { if (auth.currentUser && isBusiness()) w = wallCloud ?? safeWall(localStorage.getItem(wallKey())); } catch (e) {}
    if (!w.startsWith("url(")) w = "";                                  // older gradient choices are no longer used
    const tint = "color-mix(in srgb,var(--bg-color) 22%,transparent)";
    document.body.classList.toggle("has-wall", !!w);
    wallLayer.style.backgroundImage = w ? `linear-gradient(${tint},${tint}),${w}` : "";
}
function setWall(w) {
    if (!requireBusiness("Your own wallpaper is part of Business.")) return;
    showWall(w); pushWall(w.slice(5, -2));
}
const wallBox = document.createElement("div");
wallBox.innerHTML = `<div class="font-group-label">Wallpaper · Business</div><div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px"><label class="btn ghost">Upload your own picture<input id="wall-file" type="file" accept="image/jpeg,image/png,image/webp" hidden></label><button type="button" class="btn ghost" id="wall-clear">Remove wallpaper</button></div><p id="wall-status" class="card-sub" role="status"></p>`;
$("preset-row").after(wallBox);
$("wall-clear").onclick = () => { if (!auth.currentUser) return; showWall(""); pushWall(""); };
$("wall-file").onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = "";
    if (!file || !requireBusiness("Your own wallpaper is part of Business.")) return;
    try {
        const img = await createImageBitmap(await checkImageFile(file)), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = img.width * k; c.height = img.height * k; const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        // shrink until it fits in one synced document
        let q = .8, out = c.toDataURL("image/jpeg", q);
        while (out.length > WALL_MAX - 10 && c.width > 200) {
            if (q > .5) q -= .1;
            else { const w = c.width * .8, h = c.height * .8; c.width = w; c.height = h; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); }
            out = c.toDataURL("image/jpeg", q);
        }
        setWall(`url("${out}")`);
    } catch (err) { showToast(err.userMessage || "Couldn't open that picture."); }
};

const basePlanUI = updateProUI;
updateProUI = () => { basePlanUI(); applyWall(); renderDeep(); };
auth.onAuthStateChanged(u => { $("ai-report").innerHTML = ""; watchWall(u); if (!u) applyWall(); });

// The plan can load before this file does. If it already has, show the saved wallpaper now.
if (window.__subReady) updateProUI();

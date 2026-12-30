// Business workspace. Loaded after the main script; uses its $, userDoc, showToast, isBusiness, saveFile, csv.
let biz = null, bizUid = "", bizTab = "Dashboard";
const bizEsc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => biz.currency + " " + (+n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString("en-CA");
const bizRef = () => userDoc().collection("meta").doc("business");
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const sum = (a) => a.reduce((t, x) => t + x.amount, 0);
const overdue = (i) => !i.paid && i.due < today();

async function openBusiness() {
    if (!isBusiness()) { openPaywall("Clients, invoicing and profit reports are part of Business.", "business"); return; }
    closeSheets(); closeSettings();
    const uid = auth.currentUser.uid;
    try {
        const snap = await bizRef().get();
        biz = { name: "", currency: "KES", tax: 0, next: 1, clients: [], invoices: [], expenses: [], ...(snap.exists ? snap.data() : {}) };
        bizUid = uid;
        // bring over expenses saved by the earlier device-only version
        const key = "biz_expenses_" + uid, old = JSON.parse(localStorage.getItem(key) || "[]");
        if (old.length) { biz.expenses.push(...old.map(e => ({ id: newId(), category: "Other", ...e }))); if (await bizSave()) localStorage.removeItem(key); }
    } catch (e) { showToast("Couldn't load your business data. Check your connection."); return; }
    $("biz-overlay").style.display = "flex"; bizRender();
}
async function bizSave() {
    if (!biz || bizUid !== auth.currentUser.uid) return false;
    try { await bizRef().set(biz); return true; } catch (e) { showToast("Not saved. Check your connection."); return false; }
}
const field = (id, label, type = "text", value = "") => `<label style="display:block;font-size:.75rem">${label}<input id="${id}" class="field-input" type="${type}" value="${bizEsc(value)}"></label>`;
const btn = (act, label, id = "") => `<button type="button" class="btn ghost" data-act="${act}" data-id="${id}">${label}</button>`;
const row = (text, buttons) => `<div style="border-bottom:1px solid var(--border);padding:8px 0">${text}<div>${buttons}</div></div>`;

const bizViews = {
    Dashboard() {
        const month = today().slice(0, 7), paid = biz.invoices.filter(i => i.paid), due = biz.invoices.filter(i => !i.paid);
        const line = (label, m) => { const inc = sum(paid.filter(i => i.paidOn.startsWith(m))), out = sum(biz.expenses.filter(e => e.date.startsWith(m))); return row(`<b>${label}</b><br>Income ${money(inc)}<br>Expenses ${money(out)}<br><b>Profit ${money(inc - out)}</b>`, ""); };
        return line("This month", month) + line("All time", "") + row(`Awaiting payment: ${money(sum(due))}<br>Overdue: ${money(sum(due.filter(overdue)))}`, "");
    },
    Invoices() {
        return field("b-client", "Client name") + `<label style="font-size:.75rem">Items, one per line: description, quantity, price<textarea id="b-items" class="field-input" rows="3" placeholder="Logo design, 1, 5000"></textarea></label>` + field("b-due", "Due date", "date", today()) + btn("invoice", "Create invoice") +
            [...biz.invoices].reverse().map(i => row(`<b>${i.no}</b> · ${bizEsc(i.client)} · ${money(i.amount)} · ${i.paid ? "Paid" : overdue(i) ? " Overdue" : "Due " + bizEsc(i.due)}`,
                btn("paid", i.paid ? "Mark unpaid" : "Mark paid", i.id) + btn("download", "Download", i.id) + (i.paid ? "" : btn("remind", "Copy reminder", i.id)) + btn("delInvoice", "Delete", i.id))).join("");
    },
    Clients() {
        return field("c-name", "Name") + field("c-contact", "Phone or email") + field("c-note", "Notes") + btn("client", "Add client") +
            biz.clients.map(c => { const inv = biz.invoices.filter(i => i.client.toLowerCase() === c.name.toLowerCase()); return row(`<b>${bizEsc(c.name)}</b> ${bizEsc(c.contact)}<br>${bizEsc(c.note)}<br>Paid ${money(sum(inv.filter(i => i.paid)))} · Owes ${money(sum(inv.filter(i => !i.paid)))}`, btn("delClient", "Delete", c.id)); }).join("");
    },
    Expenses() {
        return field("e-what", "What was it for?") + field("e-cat", "Category", "text", "Other") + field("e-amount", "Amount", "number") + field("e-date", "Date", "date", today()) + btn("expense", "Add expense") +
            [...biz.expenses].sort((a, b) => b.date.localeCompare(a.date)).map(e => row(`${bizEsc(e.date)} · ${bizEsc(e.what)} (${bizEsc(e.category)}) · ${money(e.amount)}`, btn("delExpense", "Delete", e.id))).join("");
    },
    Settings() {
        return field("s-name", "Business name", "text", biz.name) + field("s-cur", "Currency", "text", biz.currency) + field("s-tax", "Tax % added to new invoices", "number", biz.tax) + btn("settings", "Save") + btn("exportInv", "Export invoices (CSV)") + btn("exportExp", "Export expenses (CSV)") + btn("exportTasks", "Export tasks (CSV)");
    }
};
function bizRender() {
    $("biz-tabs").innerHTML = Object.keys(bizViews).map(t => `<button type="button" class="btn ${t === bizTab ? "primary" : "ghost"}" data-act="tab" data-id="${t}">${t}</button>`).join("");
    $("biz-body").innerHTML = bizViews[bizTab]();
}
function invoiceHtml(i) {
    return `<!doctype html><meta charset="utf-8"><title>${i.no}</title><body style="font-family:sans-serif;max-width:640px;margin:40px auto"><h1>${bizEsc(biz.name || "Invoice")}</h1><p>Invoice ${i.no}<br>Date ${i.date}<br>Due ${bizEsc(i.due)}<br>To: ${bizEsc(i.client)}</p><table width="100%" cellpadding="6">${i.items.map(x => `<tr><td>${bizEsc(x.d)}</td><td>${x.q} × ${x.p.toFixed(2)}</td><td align="right">${(x.q * x.p).toFixed(2)}</td></tr>`).join("")}</table><hr><p align="right">Tax ${i.tax}%<br><b>Total ${bizEsc(i.currency)} ${i.amount.toFixed(2)}</b></p>`;
}
const v = (id) => $(id).value.trim();
$("biz-overlay").addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const { act, id } = b.dataset;
    if (act === "close") { $("biz-overlay").style.display = "none"; return; }
    if (!isBusiness() || !biz || bizUid !== auth.currentUser.uid) { $("biz-overlay").style.display = "none"; return; }
    if (act === "tab") { bizTab = id; bizRender(); return; }
    const inv = biz.invoices.find(i => i.id === id);
    if (act === "download") return saveFile(inv.no + ".html", invoiceHtml(inv), "text/html");
    if (act === "remind") { try { await navigator.clipboard.writeText(`Hi ${inv.client}, a friendly reminder that invoice ${inv.no} for ${inv.currency} ${inv.amount.toFixed(2)} is due ${inv.due}. Thank you!`); showToast("Reminder copied"); } catch (e) { showToast("Couldn't copy."); } return; }
    if (act === "exportInv") return saveFile("invoices.csv", csv([["No", "Client", "Date", "Due", "Currency", "Total", "Paid on"], ...biz.invoices.map(i => [i.no, i.client, i.date, i.due, i.currency, i.amount, i.paidOn])]), "text/csv");
    if (act === "exportExp") return saveFile("expenses.csv", csv([["Date", "Description", "Category", "Amount"], ...biz.expenses.map(e => [e.date, e.what, e.category, e.amount])]), "text/csv");
    if (act === "exportTasks") return saveFile("tasks.csv", csv([["Task", "Term", "Done"], ...allTasksCache.map(t => [t.text || t.name || t.title, t.term, t.executed ? "Yes" : "No"])]), "text/csv");
    if (act.startsWith("del") && !confirmTap(b)) return;
    const before = JSON.stringify(biz);
    if (act === "invoice") {
        const items = v("b-items").split("\n").filter(l => l.trim()).map(l => { const p = l.split(",").map(s => s.trim()), price = parseFloat(p.pop()), q = parseFloat(p.pop()); return { d: p.join(", "), q, p: price }; });
        if (!v("b-client") || !v("b-due") || !items.length || items.some(x => !x.d || !(x.q > 0) || !(x.p >= 0))) { showToast("Add a client, due date and items like: Design, 1, 5000"); return; }
        const amount = Math.round(items.reduce((t, x) => t + x.q * x.p, 0) * (100 + biz.tax)) / 100;
        biz.invoices.push({ id: newId(), no: "INV-" + String(biz.next++).padStart(4, "0"), client: v("b-client"), items, tax: biz.tax, currency: biz.currency, amount, date: today(), due: v("b-due"), paid: false, paidOn: "" });
    }
    if (act === "paid") { inv.paid = !inv.paid; inv.paidOn = inv.paid ? today() : ""; }
    if (act === "client") { if (!v("c-name")) return showToast("Add a name."); biz.clients.push({ id: newId(), name: v("c-name"), contact: v("c-contact"), note: v("c-note") }); }
    if (act === "expense") { const amount = parseFloat(v("e-amount")); if (!v("e-what") || !v("e-date") || !(amount > 0)) return showToast("Add a description, amount and date."); biz.expenses.push({ id: newId(), what: v("e-what"), category: v("e-cat") || "Other", amount, date: v("e-date") }); }
    if (act === "settings") Object.assign(biz, { name: v("s-name"), currency: v("s-cur").toUpperCase() || "KES", tax: Math.max(0, parseFloat(v("s-tax")) || 0) });
    if (act === "delInvoice") biz.invoices = biz.invoices.filter(i => i.id !== id);
    if (act === "delClient") biz.clients = biz.clients.filter(c => c.id !== id);
    if (act === "delExpense") biz.expenses = biz.expenses.filter(e => e.id !== id);
    if (!(await bizSave())) biz = JSON.parse(before); else if (act === "settings") showToast("Saved");
    bizRender();
});
function confirmTap(b) { if (b.dataset.sure) return true; b.dataset.sure = "1"; b.textContent = "Tap again to delete"; return false; }
$("biz-open").onclick = openBusiness;

(function () {
  var S = window.SITE || {};
  // fill config values
  document.querySelectorAll("[data-cfg]").forEach(function (el) { var v = S[el.dataset.cfg]; if (v !== undefined) el.textContent = v; });
  document.querySelectorAll("[data-cfg-href]").forEach(function (el) {
    var k = el.dataset.cfgHref;
    if (k === "mailto") { el.href = "mailto:" + S.email; if (!el.textContent.trim()) el.textContent = S.email; }
    else if (S[k]) el.href = S[k];
  });
  document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
  // theme toggle
  var root = document.documentElement, saved = null;
  try { saved = localStorage.getItem("legal_theme"); } catch (e) {}
  if (saved) root.dataset.theme = saved;
  var tg = document.getElementById("theme-toggle");
  function paint() { var light = root.dataset.theme === "light" || (!root.dataset.theme && matchMedia("(prefers-color-scheme:dark)").matches); if (tg) tg.textContent = light ? "\u263E" : "\u2600"; }
  paint();
  if (tg) tg.onclick = function () {
    var light = root.dataset.theme === "light" || (!root.dataset.theme && matchMedia("(prefers-color-scheme:dark)").matches);
    root.dataset.theme = light ? "dark" : "light"; try { localStorage.setItem("legal_theme", root.dataset.theme); } catch (e) {} paint();
  };
  // table of contents + scroll spy
  var heads = document.querySelectorAll(".doc h2"), toc = document.getElementById("toc");
  if (toc && heads.length) {
    var links = [];
    heads.forEach(function (h, i) {
      if (!h.id) h.id = "s" + (i + 1) + "-" + h.textContent.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
      var a = document.createElement("a"); a.href = "#" + h.id; a.textContent = h.textContent; toc.appendChild(a); links.push(a);
    });
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { links.forEach(function (l) { l.classList.toggle("on", l.hash === "#" + e.target.id); }); } });
      }, { rootMargin: "-90px 0px -70% 0px" });
      heads.forEach(function (h) { io.observe(h); });
    }
  }
  // reading progress
  var bar = document.querySelector(".progress i");
  function prog() { var h = document.documentElement; var p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight); if (bar) bar.style.width = Math.min(100, p * 100) + "%"; }
  addEventListener("scroll", prog, { passive: true }); prog();
  // reveal
  var fades = document.querySelectorAll(".fade");
  if ("IntersectionObserver" in window) {
    var fo = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); fo.unobserve(e.target); } }); }, { threshold: .08 });
    fades.forEach(function (f) { fo.observe(f); });
  } else fades.forEach(function (f) { f.classList.add("in"); });
  // contact form -> mailto
  var cf = document.getElementById("contact-form");
  if (cf) cf.addEventListener("submit", function (e) {
    e.preventDefault();
    var f = new FormData(cf), subj = "[" + f.get("topic") + "] " + (f.get("subject") || "Message from " + (f.get("name") || "a user"));
    var body = (f.get("message") || "") + "\n\n---\nName: " + (f.get("name") || "") + "\nAccount email: " + (f.get("email") || "");
    location.href = "mailto:" + S.email + "?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(body);
  });
  var cp = document.getElementById("copy-email");
  if (cp) cp.onclick = function () { navigator.clipboard.writeText(S.email).then(function () { cp.textContent = "Copied \u2713"; setTimeout(function () { cp.textContent = "Copy email"; }, 1600); }); };
})();

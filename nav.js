// Side navigation: pinned, or it follows the pointer.
// Hover or focus on the panel opens it. Working elsewhere folds it to a rail. Idle for a while, it slides away.
(() => {
    const app = document.querySelector(".app"), sb = document.getElementById("sidebar"), btn = document.getElementById("nav-toggle");
    if (!app || !sb || !btn) return;
    const wide = window.matchMedia("(min-width: 901px)");
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const main = document.querySelector(".main");
    const edge = document.createElement("div");
    edge.className = "nav-edge";
    document.body.appendChild(edge);

    const PIN_ON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/><path d="M14 10l-2 2 2 2"/></svg>';
    const PIN_OFF = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/><path d="M15 10l2 2-2 2"/></svg>';

    let pinned = false; try { pinned = localStorage.getItem("navPinned") === "1"; } catch (e) {}
    let mode = "rail", tOpen = 0, tClose = 0, tIdle = 0;

    function paint() {
        app.classList.remove("nav-pinned", "nav-rail", "nav-open", "nav-hidden");
        app.classList.add(pinned ? "nav-pinned" : "nav-" + mode);
        edge.style.display = !pinned && mode === "hidden" && wide.matches && fine.matches ? "block" : "none";
        btn.classList.toggle("is-pinned", pinned);
        btn.innerHTML = pinned ? PIN_ON : PIN_OFF;
        btn.setAttribute("aria-pressed", String(pinned));
        btn.setAttribute("aria-label", pinned ? "Unpin menu" : "Pin menu open");
        // the active-item marker measures itself again once the panel has moved
        clearTimeout(paint.t); paint.t = setTimeout(() => window.dispatchEvent(new Event("resize")), 720);
    }
    function set(next, delay = 0) {
        clearTimeout(tOpen); clearTimeout(tClose);
        const go = () => { if (mode !== next) { mode = next; paint(); } };
        if (delay) tOpen = setTimeout(go, delay); else go();
    }
    const auto = () => wide.matches && fine.matches && !pinned;

    sb.addEventListener("pointerenter", () => { if (auto()) set("open", 90); });
    sb.addEventListener("pointerleave", () => { if (auto()) { clearTimeout(tOpen); tClose = setTimeout(() => set("rail"), 260); } });
    sb.addEventListener("focusin", () => { if (auto()) set("open"); });
    sb.addEventListener("focusout", () => { if (auto()) set("rail", 120); });

    edge.addEventListener("pointerenter", () => {
        if (!auto()) return;
        set("open", 60);
        clearTimeout(tClose); tClose = setTimeout(() => { if (!sb.matches(":hover")) set("rail"); }, 1400);   // peek, then fold back if not used
    });

    // working on the content folds the panel to the rail
    main && main.addEventListener("pointerdown", () => { if (auto() && mode === "open") set("rail"); });
    main && main.addEventListener("pointermove", () => { if (auto() && mode === "open" && !sb.matches(":hover")) set("rail", 200); });

    // no movement for a while: the panel slides away
    function idle() {
        clearTimeout(tIdle);
        tIdle = setTimeout(() => { if (auto() && !sb.matches(":hover") && !sb.contains(document.activeElement)) set("hidden"); }, 6500);
    }
    ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"].forEach(ev => document.addEventListener(ev, idle, { passive: true }));
    idle();

    // the pin button keeps it open all the time
    btn.addEventListener("click", () => {
        pinned = !pinned;
        try { localStorage.setItem("navPinned", pinned ? "1" : "0"); } catch (e) {}
        if (!pinned) mode = "rail";
        paint();
    });
    wide.addEventListener("change", () => { mode = "rail"; paint(); });
    paint();
})();

// every screen change plays the entrance animation (see glass.css)
if (main) {
    new MutationObserver(() => {
        main.classList.remove("enter"); void main.offsetWidth; main.classList.add("enter");
        clearTimeout(main._enterT); main._enterT = setTimeout(() => main.classList.remove("enter"), 1600);
    }).observe(main, { attributes: true, attributeFilter: ["data-view"] });
}

// switchflow motion helpers. Add-on only: it doesn't touch data or payments.
(() => {
  let tap = { x: innerWidth / 2, y: innerHeight / 2 };
  const squash = (el) => { if (!el) return; el.classList.remove("fx-squash"); void el.offsetWidth; el.classList.add("fx-squash"); };
  addEventListener("pointerdown", (e) => { tap = { x: e.clientX, y: e.clientY }; }, true);
  addEventListener("click", (e) => {
    const seg = e.target.closest(".seg, .seg-tabs, #bnav, #nav-group");
    if (seg) squash(seg.querySelector(".seg-ind, .bn-ind, .nav-ind"));
    squash(e.target.closest(".check"));
  }, true);

  // tap pill glide for filter chips and settings tabs
  ["filter-chips", "set-tabs"].forEach((id) => {
    const box = document.getElementById(id); if (!box) return;
    const pill = document.createElement("i"); pill.className = "fx-pill"; box.classList.add("fx-glide"); box.appendChild(pill);
    const move = () => {
      const on = box.querySelector("button.active, button.on");
      pill.hidden = !on || !on.offsetWidth; if (pill.hidden) return;
      pill.style.width = on.offsetWidth + "px"; pill.style.height = on.offsetHeight + "px";
      pill.style.translate = `${on.offsetLeft}px ${on.offsetTop}px`;
    };
    new MutationObserver(move).observe(box, { subtree: true, attributes: true, attributeFilter: ["class"] });
    new ResizeObserver(move).observe(box);
  });

  // skeleton until the first tasks arrive
  ["short-term-tasks", "long-term-tasks", "executed-tasks"].forEach((id) => {
    const ul = document.getElementById(id); if (!ul || ul.children.length) return;
    ul.classList.add("fx-loading");
    let timer;
    const ready = () => { clearTimeout(timer); watch.disconnect(); ul.classList.replace("fx-loading", "fx-ready"); setTimeout(() => ul.classList.remove("fx-ready"), 700); };
    const watch = new MutationObserver(ready);
    watch.observe(ul, { childList: true });
    timer = setTimeout(ready, 3000);
  });

  // button to progress: any .btn that disables itself while working
  new MutationObserver((list) => list.forEach(({ target }) => {
    if (target.classList.contains("btn")) target.classList.toggle("fx-busy", target.disabled);
  })).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["disabled"] });

  // pop-ups grow from where you tapped
  const shown = new WeakMap();
  document.querySelectorAll(".modal-overlay").forEach((overlay) => {
    const check = () => {
      const open = getComputedStyle(overlay).display !== "none" && getComputedStyle(overlay).visibility !== "hidden";
      const box = overlay.querySelector(".modal") || overlay.firstElementChild;
      if (open && !shown.get(overlay) && box) {
        requestAnimationFrame(() => {
          const r = box.getBoundingClientRect();
          box.style.transformOrigin = `${tap.x - r.left}px ${tap.y - r.top}px`;
          box.classList.remove("fx-pop"); void box.offsetWidth; box.classList.add("fx-pop");
        });
      }
      shown.set(overlay, open);
    };
    check();
    new MutationObserver(check).observe(overlay, { attributes: true, attributeFilter: ["class", "style", "hidden"] });
  });
})();

// theme wipe, check draw, delete collapse, number roll, toast stack
(() => {
  // dark mode wipe: replay the theme tap inside a view transition
  let replay = false;
  addEventListener("click", (e) => {
    const b = e.target.closest("#preset-row > *, .swatch");
    if (!b || replay || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    e.preventDefault(); e.stopImmediatePropagation();
    document.documentElement.style.setProperty("--fx-x", e.clientX + "px");
    document.documentElement.style.setProperty("--fx-y", e.clientY + "px");
    document.startViewTransition(() => { replay = true; try { b.click(); } finally { replay = false; } });
  }, true);

  new MutationObserver((list) => list.forEach((m) => {
    const el = m.target;
    if (m.attributeName === "aria-pressed" && el.classList.contains("check")) el.classList.toggle("fx-draw", el.getAttribute("aria-pressed") === "true");
    // delete (and execute) collapse
    if (m.attributeName === "class" && el.matches("li.task.leaving") && !el.dataset.fxGone) {
      el.dataset.fxGone = "1"; el.style.overflow = "hidden";
      el.animate([{ height: el.offsetHeight + "px", opacity: 1 }, { height: "0px", opacity: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, borderWidth: 0 }], { duration: 220, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" });
    }
  })).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class", "aria-pressed"] });

  // number odometer: digits roll in when a count changes
  document.querySelectorAll(".sum-num, .nc, .seg-tabs i").forEach((el) => {
    new MutationObserver(() => {
      if (!el.getAnimations().length) el.animate([{ translate: "0 70%", opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: 380, easing: "cubic-bezier(.34,1.56,.64,1)" });
    }).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // toast stack: newest at the bottom, older ones move up
  const stack = () => [...document.querySelectorAll("body > .toast")].reverse().forEach((t, i) => { t.style.translate = `0 ${-i * 52}px`; });
  new MutationObserver(stack).observe(document.body, { childList: true });
})();

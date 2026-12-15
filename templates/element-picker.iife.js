/* element-picker (dev only) — plain <script> build; installs itself. Options: set window.ElementPickerOptions before this script. Source: element-picker.ts */
(() => {
  // templates/element-picker.ts
  var COMPONENTS_ENABLED = false;
  var compsOn = COMPONENTS_ENABLED;
  var HELP_ENABLED = false;
  var helpOn = HELP_ENABLED;
  var LIBRARIES_ENABLED = false;
  var libsOn = LIBRARIES_ENABLED;
  var ICONS_ENABLED = false;
  var iconsOn = ICONS_ENABLED;
  var INTRO_ENABLED = false;
  var introOn = INTRO_ENABLED;
  var ATTR = "data-element-picker";
  var KEPT_ATTRS = ["aria-label", "role", "placeholder", "title", "type", "name", "href", "data-testid"];
  var DEFAULT_BRIDGE = "http://127.0.0.1:47381";
  var DEFAULT_APPLY = ["/__element-picker/apply", "http://127.0.0.1:47382/__element-picker/apply"];
  var opts = {};
  var mode = "off";
  var hovered = null;
  var selected = null;
  var trail = [];
  var collected = [];
  var box;
  var tag;
  var selBox;
  var sizeTag;
  var toggle;
  var toast;
  var panel;
  var ro = null;
  var multi = [];
  var extraBoxes = [];
  var ui = { pad4: false, rad4: false, minmax: false };
  var edits = /* @__PURE__ */ new Map();
  var origStyle = /* @__PURE__ */ new WeakMap();
  var swallowed = /* @__PURE__ */ new Set();
  var bridgeRetryAt = 0;
  var store = {
    get: (k) => {
      try {
        return localStorage.getItem(`element-picker:${k}`);
      } catch {
        return null;
      }
    },
    set: (k, v) => {
      try {
        localStorage.setItem(`element-picker:${k}`, v);
      } catch {
      }
    }
  };
  var theme = "dark";
  var collapsed = false;
  var fab;
  var dropLine;
  var dropBox;
  var intro;
  var ghost;
  var view = "design";
  var panelPos = null;
  var panelSide = "right";
  var panelDrag = null;
  function installElementPicker(options = {}) {
    if (document.querySelector(`[${ATTR}="toggle"]`)) return;
    opts = options;
    compsOn = COMPONENTS_ENABLED || options.components === true || window.__EP_COMPONENTS__ === true;
    helpOn = HELP_ENABLED || options.help === true || window.__EP_HELP__ === true;
    libsOn = LIBRARIES_ENABLED || options.libraries === true || window.__EP_LIBRARIES__ === true;
    iconsOn = ICONS_ENABLED || options.icons === true || window.__EP_ICONS__ === true;
    introOn = INTRO_ENABLED || options.intro === true || window.__EP_INTRO__ === true;
    const saved = store.get("theme");
    theme = saved === "light" || saved === "dark" ? saved : typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    collapsed = store.get("collapsed") === "1";
    try {
      const pp = JSON.parse(store.get("panelpos") || "null");
      panelPos = pp && Number.isFinite(pp.x) && Number.isFinite(pp.y) ? { x: pp.x, y: pp.y } : null;
    } catch {
      panelPos = null;
    }
    libUi.open = store.get("libs") === "open";
    injectStyles();
    box = el("div", "box");
    tag = el("div", "tag");
    selBox = el("div", "sel");
    selBox.innerHTML = "<i></i><i></i><i></i><i></i>";
    sizeTag = el("div", "size");
    toast = el("div", "toast");
    panel = el("div", "panel");
    fab = el("button", "fab");
    fab.setAttribute("type", "button");
    dropLine = el("div", "drop");
    dropBox = el("div", "dropbox");
    intro = el("div", "intro");
    ghost = el("div", "ghost");
    toggle = el("div", "toggle");
    toggle.innerHTML = `<button type="button" data-mode="pick" title="Pick an element and copy a reference to it for Claude (Alt+Shift+X)">${I.pick}<span>Pick</span></button><button type="button" data-mode="edit" title="Edit an element's design live \u2014 saves to your CSS (Alt+Shift+E)">${I.edit}<span>Edit</span></button>` + (compsOn ? `<button type="button" data-mode="components" title="Your Figma components: browse, drag onto the page, apply or link (Alt+Shift+C)">${I.comps}<span>Components</span></button>` : "") + (helpOn || iconsOn ? `<i class="ep-sep"></i>` : "") + (helpOn ? `<button type="button" class="ep-ico" data-ui="help" title="What is this? How it works and the keyboard shortcuts" aria-label="Help">${I.help}</button>` : "") + (iconsOn ? `<button type="button" class="ep-ico" data-ui="theme"></button><button type="button" class="ep-ico" data-ui="collapse"></button>` : "");
    document.body.append(box, tag, selBox, sizeTag, toast, panel, toggle, fab, dropLine, dropBox, intro, ghost);
    paintToggleUi();
    for (const type of ["keydown", "keyup", "keypress"]) window.addEventListener(type, onKey, true);
    document.addEventListener("mousemove", onMove, true);
    window.addEventListener("click", onClick, true);
    window.addEventListener("pointermove", (e) => scrub && (e.stopImmediatePropagation(), onScrubMove(e)), true);
    window.addEventListener("pointermove", (e) => (press || drag) && onDragMove(e), true);
    window.addEventListener("pointermove", (e) => (cardPress || panelDrag) && onUiDragMove(e), true);
    window.addEventListener("dblclick", onDblClick, true);
    for (const type of ["pointerup", "pointercancel"]) {
      window.addEventListener(type, (e) => {
        if (press || drag || dragCancelled) endDrag(type === "pointerup" ? e : null);
        if (cardPress || panelDrag) endUiDrag(type === "pointerup" ? e : null);
        if (scrub) endScrub();
        if (renderAfter) setTimeout(() => renderAfter && render(), 0);
      }, true);
    }
    for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup", "focusin", "touchstart"]) {
      window.addEventListener(
        type,
        (e) => {
          if (isOwn(e.target)) {
            if (type === "focusin") onFieldFocus(e.target);
            else if (!isControl(e.target)) {
              e.preventDefault();
              if (type === "pointerdown") onOwnPress(e);
            }
            e.stopImmediatePropagation();
          } else if (mode !== "off") {
            if (type !== "focusin") e.preventDefault();
            e.stopImmediatePropagation();
            if (type === "pointerdown" && mode === "edit") onPagePress(e);
          }
        },
        { capture: true, passive: false }
      );
    }
    for (const type of ["focusout", "blur"]) {
      window.addEventListener(
        type,
        (e) => {
          const fe = e;
          if (isOwn(fe.target)) {
            if (type === "focusout") onFieldBlur(fe.target);
            e.stopImmediatePropagation();
          } else if (isOwn(fe.relatedTarget)) e.stopImmediatePropagation();
        },
        true
      );
    }
    for (const type of ["input", "change"]) {
      window.addEventListener(
        type,
        (e) => {
          if (!isOwn(e.target)) return;
          e.stopImmediatePropagation();
          if (type === "input") onInput(e.target);
          else onChange(e.target);
        },
        true
      );
    }
    const follow2 = () => {
      if (hovered && box.style.display === "block") show(hovered);
      if (selected) placeSel();
    };
    window.addEventListener("scroll", follow2, true);
    window.addEventListener("resize", follow2);
    window.addEventListener("resize", () => placePanel());
    window.addEventListener("focus", () => mode === "edit" && libsState === "loaded" && void loadLibs());
  }
  var segment = () => mode === "edit" && view === "components" ? "components" : mode;
  function setMode(want) {
    if (want === "components" && !compsOn) want = "edit";
    let next = want === "components" ? "edit" : want;
    const nextView = want === "components" ? "components" : "design";
    if (want === segment()) next = "off";
    if (mode === "edit" && next !== "edit") deselect();
    const from = segment();
    mode = next;
    view = next === "edit" ? nextView : "design";
    const root = document.documentElement;
    root.classList.toggle("element-picking", mode === "pick");
    root.classList.toggle("element-editing", mode === "edit");
    root.classList.toggle("element-components", segment() === "components");
    for (const b of Array.from(toggle.querySelectorAll("button"))) b.classList.toggle("on", !!b.dataset.mode && b.dataset.mode === segment());
    paintToggleUi();
    hovered = null;
    trail = [];
    hideHover();
    if (mode === "pick") flash("Pick: click any element to copy a reference to it for Claude. \u2191 picks its parent. Esc stops.");
    if (segment() === "edit") flash(from === "components" ? "Edit" : "Edit: click an element. Changes save to your code.");
    if (segment() === "components") flash("Components: drag a card onto the page, or select an element and apply one.");
    if (mode === "edit") void applyEndpoint();
    if (mode === "off") hideIntro();
    else if (introOn && store.get("intro") !== "done") showIntro(false);
    render();
  }
  function onKey(e) {
    if (e.type === "keydown" && e.altKey && e.shiftKey && (e.code === "KeyX" || e.code === "KeyE" || e.code === "KeyH" || e.code === "KeyC" && compsOn)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      swallowed.add(e.code);
      if (e.code === "KeyH") return setCollapsed(!collapsed);
      setMode(e.code === "KeyX" ? "pick" : e.code === "KeyC" ? "components" : "edit");
      return;
    }
    if (isOwn(e.target)) {
      e.stopImmediatePropagation();
      if (e.type === "keydown") onPanelKey(e);
      return;
    }
    if (e.type !== "keydown") {
      if (mode !== "off" || swallowed.delete(e.code)) e.stopImmediatePropagation();
      return;
    }
    if (mode === "off") return;
    const handled = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
      swallowed.add(e.code);
    };
    if (mode === "edit" && drag && e.key === "Escape") {
      handled();
      return cancelDrag();
    }
    if (mode === "edit" && !editable(e.target)) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === "KeyD" && selected) {
        handled();
        return void duplicateSelection();
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && /^Arrow(Up|Down|Left|Right)$/.test(e.key) && selected) {
        handled();
        return moveStep(e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1);
      }
      if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.key === "ArrowUp" && selected) {
        handled();
        return moveOut();
      }
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyZ") {
        handled();
        return undoRedo(e.shiftKey);
      }
      if (e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === "KeyA") {
        handled();
        return void wrapSelection();
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selected) {
        handled();
        return void deleteSelection();
      }
    }
    const editing = mode === "edit" && selected;
    if (e.key === "Escape" && pop) {
      handled();
      pop = null;
      return render();
    }
    if (e.key === "Escape") {
      handled();
      if (editing) deselect();
      else setMode("off");
    } else if (e.key === "ArrowUp") {
      handled();
      const cur = editing ? selected : hovered;
      const up = cur && parentOf(cur);
      if (cur && up && up !== document.body && up !== document.documentElement) {
        trail.push(cur);
        if (editing) select(up, true);
        else show(up);
      }
    } else if (e.key === "ArrowDown") {
      handled();
      const down = trail.pop();
      if (down) {
        if (editing) select(down, true);
        else show(down);
      }
    }
  }
  function onPanelKey(e) {
    const t = e.target;
    const text = t instanceof HTMLInputElement && t.type !== "color";
    if ((e.metaKey || e.ctrlKey) && e.code === "KeyZ" && !text) {
      e.preventDefault();
      swallowed.add(e.code);
      return undoRedo(e.shiftKey);
    }
    const field2 = t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
    if (!field2 && mode === "edit" && selected) {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.code === "KeyD") {
        e.preventDefault();
        swallowed.add(e.code);
        return void duplicateSelection();
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && /^Arrow(Up|Down|Left|Right)$/.test(e.key)) {
        e.preventDefault();
        swallowed.add(e.code);
        return moveStep(e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1);
      }
      if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.key === "ArrowUp") {
        e.preventDefault();
        swallowed.add(e.code);
        return moveOut();
      }
    }
    if (t instanceof HTMLInputElement && t.dataset.lib) {
      if (e.key === "Enter") {
        e.preventDefault();
        if (t.dataset.lib === "token") void libSaveToken();
        else if (t.dataset.lib !== "cq") void libAnalyze(t.value.trim());
      } else if (e.key === "Escape") {
        e.preventDefault();
        swallowed.add(e.code);
        t.blur();
      }
      return;
    }
    if (e.key === "Escape" && pop) {
      e.preventDefault();
      swallowed.add(e.code);
      pop = null;
      return render();
    }
    if (t instanceof HTMLInputElement && t.type !== "color" && (t.dataset.f || t.dataset.c)) {
      if (e.key === "Enter") {
        e.preventDefault();
        commitField(t);
      } else if (e.key === "Escape") {
        e.preventDefault();
        swallowed.add(e.code);
        revertField(t);
        t.blur();
      } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && t.dataset.f) {
        e.preventDefault();
        nudgeField(t, (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      swallowed.add(e.code);
      t.blur();
      if (mode === "edit" && selected) deselect();
    }
  }
  function onMove(e) {
    if (mode === "off" || scrub || drag || cardDrag) return;
    const target = deepElementFromPoint(e.clientX, e.clientY);
    if (!target || isOwn(target)) {
      if (mode === "edit") {
        hovered = null;
        hideHover();
      }
      return;
    }
    if (mode === "edit") {
      if (target === hovered) return;
      if (target === selected || target === document.body || target === document.documentElement) {
        hovered = target;
        hideHover();
      } else show(target);
      return;
    }
    if (target === hovered || trail.includes(target)) return;
    trail = [];
    show(target);
  }
  function onClick(e) {
    if (eatClick) {
      eatClick = false;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (isOwn(e.target)) {
      if (!isControl(e.target)) e.preventDefault();
      e.stopImmediatePropagation();
      const t = e.target;
      const seg = t.closest("[data-mode]");
      if (seg && t.closest(`[${ATTR}="toggle"]`)) return setMode(seg.getAttribute("data-mode"));
      if (t.closest(`[${ATTR}="fab"]`)) return setCollapsed(false);
      const uiBtn = t.closest("[data-ui]");
      const which = uiBtn?.getAttribute("data-ui");
      if (which === "intro-ok") {
        store.set("intro", "done");
        return hideIntro();
      }
      if (uiBtn && t.closest(`[${ATTR}="toggle"]`)) {
        if (which === "help") return intro.classList.contains("on") ? hideIntro() : showIntro(true);
        return which === "theme" ? setTheme(theme === "dark" ? "light" : "dark") : setCollapsed(true);
      }
      const a = t.closest("[data-action]");
      if (a) onAction(a.dataset.action ?? "", a);
      else if (pop && !t.closest(".ep-pop")) {
        pop = null;
        render();
      } else if (renderAfter) render();
      return;
    }
    if (mode === "off") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (mode === "edit") {
      const t = hovered ?? deepElementFromPoint(e.clientX, e.clientY);
      if (!t || isOwn(t) || t === document.body || t === document.documentElement) {
        if (!e.shiftKey) deselect();
      } else if (e.shiftKey && selected) toggleSelect(t);
      else if (t !== selected || multi.length > 1) select(t);
      return;
    }
    if (!hovered) return;
    const ref = describe(hovered);
    collected = e.shiftKey ? [...collected, ref] : [ref];
    void deliver([ref], collected);
    if (!e.shiftKey) setMode("off");
  }
  function show(target) {
    hovered = target;
    const r = target.getBoundingClientRect();
    Object.assign(box.style, { display: "block", top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
    const comp = owners(target).find((o) => !o.library);
    tag.textContent = `${comp ? comp.name + " \u203A " : ""}${short(target)}  ${Math.round(r.width)}\xD7${Math.round(r.height)}`;
    tag.style.display = "block";
    tag.style.top = `${r.top < 28 ? r.bottom + 4 : r.top - 24}px`;
    tag.style.left = `${Math.max(4, Math.min(r.left, innerWidth - tag.offsetWidth - 4))}px`;
  }
  function hideHover() {
    box.style.display = tag.style.display = "none";
  }
  function deepElementFromPoint(x, y) {
    let t = document.elementFromPoint(x, y);
    while (t?.shadowRoot) {
      const inner = t.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === t) break;
      t = inner;
    }
    return t;
  }
  function parentOf(n) {
    if (n.parentElement) return n.parentElement;
    const root = n.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }
  function select(n, keepTrail = false) {
    blurField();
    if (!keepTrail) trail = [];
    selected = n;
    multi = [n];
    ruleCache = null;
    pop = null;
    inst = null;
    hideHover();
    ro?.disconnect();
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => placeSel());
      ro.observe(n);
    }
    st = { kind: "idle", chip: "", text: "" };
    render();
    placeSel();
  }
  function deselect() {
    blurField();
    selected = null;
    multi = [];
    inst = null;
    for (const b of extraBoxes) b.style.display = "none";
    trail = [];
    ro?.disconnect();
    ro = null;
    selBox.style.display = sizeTag.style.display = "none";
    render();
  }
  function placeSel() {
    placePanelSoon();
    if (!selected) return;
    if (!selected.isConnected) return deselect();
    const r = selected.getBoundingClientRect();
    Object.assign(selBox.style, { display: "block", top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
    sizeTag.textContent = `${+r.width.toFixed(1)} \xD7 ${+r.height.toFixed(1)}`;
    sizeTag.style.display = "block";
    sizeTag.style.top = `${r.bottom + 26 < innerHeight ? r.bottom + 6 : Math.max(4, r.bottom - 24)}px`;
    sizeTag.style.left = `${Math.max(4, Math.min(r.left + r.width / 2 - sizeTag.offsetWidth / 2, innerWidth - sizeTag.offsetWidth - 4))}px`;
    const others = multi.filter((m) => m !== selected && m.isConnected);
    while (extraBoxes.length < others.length) {
      const b = el("div", "sel2");
      document.body.append(b);
      extraBoxes.push(b);
    }
    extraBoxes.forEach((b, i) => {
      const o = others[i];
      if (!o) return void (b.style.display = "none");
      const q = o.getBoundingClientRect();
      Object.assign(b.style, { display: "block", top: `${q.top}px`, left: `${q.left}px`, width: `${q.width}px`, height: `${q.height}px` });
    });
  }
  var svg = (d, vb = 12) => `<svg viewBox="0 0 ${vb} ${vb}" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  var txt = (s) => `<b class="ep-t">${s}</b>`;
  var corner = (rot) => svg(`<path d="M2 10.5V6.5a4.5 4.5 0 0 1 4.5-4.5h3.5" transform="rotate(${rot} 6 6)"/>`);
  var side = (d) => svg(`<rect x="1.5" y="1.5" width="9" height="9" rx="1" stroke-dasharray="1.5 1.5" opacity=".55"/><path d="${d}" stroke-width="1.6"/>`);
  var I = {
    lib: svg('<rect x="2" y="2" width="3.5" height="3.5" rx=".8"/><rect x="6.5" y="2" width="3.5" height="3.5" rx=".8"/><rect x="2" y="6.5" width="3.5" height="3.5" rx=".8"/><rect x="6.5" y="6.5" width="3.5" height="3.5" rx=".8"/>'),
    refresh: svg('<path d="M10 4.5A4 4 0 1 0 10.3 8"/><path d="M10.3 1.8v2.9H7.4"/>'),
    link: svg('<path d="M6.5 9.5l3-3M7.5 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M8.5 11.5l-1 1A2.5 2.5 0 0 1 4 9l1-1"/>', 16),
    key: svg('<circle cx="5" cy="10" r="2.6"/><path d="M7 8l5.5-5.5M10.5 4.5l1.5 1.5"/>', 16),
    chev: svg('<path d="M4.5 3l3 3-3 3"/>'),
    tstyle: svg('<path d="M2.5 4V3h7v1M6 3v6.5M4.5 9.5h3"/>'),
    src_figma: svg('<rect x="4" y="1.5" width="4" height="3" rx="1.5"/><rect x="4" y="4.5" width="4" height="3" rx="1.5"/><rect x="4" y="7.5" width="4" height="3" rx="1.5"/>'),
    src_tokens: svg('<path d="M4 2.5C3 2.5 3 3.2 3 4v1.2c0 .6-.4.8-1 .8.6 0 1 .2 1 .8V8c0 .8 0 1.5 1 1.5M8 2.5c1 0 1 .7 1 1.5v1.2c0 .6.4.8 1 .8-.6 0-1 .2-1 .8V8c0 .8 0 1.5-1 1.5"/>'),
    src_css: svg('<path d="M2 2.5h8M2 6h8M2 9.5h5"/>'),
    src_page: svg('<rect x="1.5" y="2" width="9" height="8" rx="1.5"/><path d="M1.5 4.5h9"/>'),
    src_here: svg('<path d="M6 1.5v2M6 8.5v2M1.5 6h2M8.5 6h2"/><circle cx="6" cy="6" r="1.5"/>'),
    collapse: svg('<path d="M10 2.5v4h4M6 13.5v-4H2M10 6.5l4.5-4.5M6 9.5L1.5 14"/>', 16),
    mvUp: svg('<path d="M6 10.5v-9M2.5 5L6 1.5 9.5 5"/>'),
    mvDown: svg('<path d="M6 1.5v9M2.5 7L6 10.5 9.5 7"/>'),
    mvOut: svg('<path d="M7 2.5H2.5v7H7M5 6h6M9 4l2 2-2 2"/>'),
    dup: svg('<rect x="1.5" y="3.5" width="6" height="7" rx="1"/><path d="M4.5 3.5V2a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-.5.5H7.5"/>'),
    apply: svg('<path d="M2 10l3-1 5.5-5.5-2-2L3 7l-1 3z"/><path d="M7.5 2.5l2 2"/>'),
    copyI: svg('<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><path d="M8.5 3.5V2a.5.5 0 0 0-.5-.5H2a.5.5 0 0 0-.5.5v6a.5.5 0 0 0 .5.5h1.5"/>'),
    search: svg('<circle cx="5.2" cy="5.2" r="3.4"/><path d="M7.8 7.8l2.7 2.7"/>'),
    sun: svg('<circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/>', 16),
    moon: svg('<path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8z"/>', 16),
    side: svg('<rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M10 2.5v11"/>', 16),
    sideOff: svg('<rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M10 2.5v11M2 14L14 2"/>', 16),
    pick: svg('<circle cx="8" cy="8" r="4.5"/><path d="M8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3"/>', 16),
    edit: svg('<path d="M3 13l.8-3.2L10.6 3a1.3 1.3 0 0 1 1.9 0l.5.5a1.3 1.3 0 0 1 0 1.9L6.2 12.2 3 13z"/><path d="M9.5 4.2l2.3 2.3"/>', 16),
    frame: svg('<path d="M4.5 1.5v13M11.5 1.5v13M1.5 4.5h13M1.5 11.5h13"/>', 16),
    x: svg('<path d="M3.5 3.5l5 5M8.5 3.5l-5 5"/>'),
    comps: svg('<path d="M8 1.8l2.4 2.4L8 6.6 5.6 4.2zM8 9.4l2.4 2.4L8 14.2l-2.4-2.4zM4.2 5.6l2.4 2.4-2.4 2.4L1.8 8zM11.8 5.6L14.2 8l-2.4 2.4L9.4 8z"/>', 16),
    help: svg('<circle cx="8" cy="8" r="6"/><path d="M6.3 6.2a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.8.6-.8 1.1v.4M8 11.4v.1"/>', 16),
    back: svg('<path d="M7.5 2.5L4 6l3.5 3.5"/>'),
    ext: svg('<path d="M7 2h3v3M10 2L5.5 6.5M9 7v2.5a.5.5 0 0 1-.5.5h-6a.5.5 0 0 1-.5-.5v-6a.5.5 0 0 1 .5-.5H5"/>'),
    plus: svg('<path d="M6 2v8M2 6h8"/>'),
    minus: svg('<path d="M2 6h8"/>'),
    right: svg('<path d="M1.5 6h9M7.5 3l3 3-3 3"/>'),
    down: svg('<path d="M6 1.5v9M3 7.5l3 3 3-3"/>'),
    wrap: svg('<path d="M1.5 3h7.5a2 2 0 0 1 0 4H3"/><path d="M4.5 5.5 3 7l1.5 1.5"/><path d="M1.5 10h4"/>'),
    gapX: svg('<rect x="1" y="2.5" width="3" height="7" rx=".6"/><rect x="8" y="2.5" width="3" height="7" rx=".6"/><path d="M5.5 6h1"/>'),
    gapY: svg('<rect x="2.5" y="1" width="7" height="3" rx=".6"/><rect x="2.5" y="8" width="7" height="3" rx=".6"/><path d="M6 5.5v1"/>'),
    padH: svg('<path d="M1.5 1.5v9M10.5 1.5v9"/><rect x="4" y="3.5" width="4" height="5" rx=".6"/>'),
    padV: svg('<path d="M1.5 1.5h9M1.5 10.5h9"/><rect x="3.5" y="4" width="5" height="4" rx=".6"/>'),
    pt: side("M1.5 1.5h9"),
    pr: side("M10.5 1.5v9"),
    pb: side("M1.5 10.5h9"),
    pl: side("M1.5 1.5v9"),
    sides: svg('<path d="M3.5 1.5h5M10.5 3.5v5M3.5 10.5h5M1.5 3.5v5"/>'),
    radius: corner(0),
    r1: corner(0),
    r2: corner(90),
    r3: corner(180),
    r4: corner(270),
    corners: svg('<path d="M1.5 4.5v-1a2 2 0 0 1 2-2h1M7.5 1.5h1a2 2 0 0 1 2 2v1M10.5 7.5v1a2 2 0 0 1-2 2h-1M4.5 10.5h-1a2 2 0 0 1-2-2v-1"/>'),
    minmax: svg('<path d="M1.5 3.5h9M1.5 8.5h9"/><circle cx="4" cy="3.5" r="1.3" fill="#2c2c2c"/><circle cx="8" cy="8.5" r="1.3" fill="#2c2c2c"/>'),
    opacity: svg('<circle cx="6" cy="6" r="4.5"/><path d="M6 1.5a4.5 4.5 0 0 1 0 9z" fill="currentColor" stroke="none"/>'),
    strokeW: svg('<path d="M1.5 2.5h9" stroke-width=".8"/><path d="M1.5 5.8h9" stroke-width="1.4"/><path d="M1.5 9.5h9" stroke-width="2.2"/>'),
    between: svg('<path d="M1.5 1.5v9M10.5 1.5v9M3.5 6h5M5 4.5 3.5 6 5 7.5M7 4.5 8.5 6 7 7.5"/>'),
    lh: svg('<path d="M1.5 1.5h9M1.5 10.5h9M4 8.5l2-5 2 5M4.7 7h2.6"/>'),
    ls: svg('<path d="M1.5 1.5v9M10.5 1.5v9M4 8.5l2-5 2 5M4.7 7h2.6"/>'),
    fs: svg('<path d="M2 3h8M6 3v6.5"/>'),
    font: svg('<path d="M3 10l3-8 3 8M4.2 7h3.6"/>'),
    "ta-left": svg('<path d="M2 3h8M2 6h5M2 9h7"/>'),
    "ta-center": svg('<path d="M2 3h8M3.5 6h5M2.5 9h7"/>'),
    "ta-right": svg('<path d="M2 3h8M5 6h5M3 9h7"/>'),
    "ta-justify": svg('<path d="M2 3h8M2 6h8M2 9h8"/>'),
    multi: svg('<rect x="1.5" y="4.5" width="8" height="8" rx="1.2"/><path d="M5 2.5h7.2a1.3 1.3 0 0 1 1.3 1.3V11"/>', 16),
    comp: svg('<path d="M8 1.8 10.6 4.4 8 7 5.4 4.4zM8 9l2.6 2.6L8 14.2l-2.6-2.6zM4.4 5.4 7 8l-2.6 2.6L1.8 8zM11.6 5.4 14.2 8l-2.6 2.6L9 8z"/>', 16),
    one: svg('<rect x="2.5" y="2.5" width="7" height="7" rx="1.5" transform="rotate(45 6 6)" stroke-dasharray="0"/>'),
    wrapIn: svg('<rect x="1" y="1.5" width="10" height="9" rx="1.5" stroke-dasharray="1.6 1.4"/><rect x="3" y="4" width="2.5" height="4" rx=".5"/><rect x="6.5" y="4" width="2.5" height="4" rx=".5"/>')
  };
  var px = (v) => {
    const n = parseFloat(v);
    return isNaN(n) ? "0" : String(+n.toFixed(2));
  };
  var px1 = (v) => String(+(parseFloat(v) || 0).toFixed(1));
  var same = (...v) => v.every((x) => x === v[0]) ? px(v[0]) : "Mixed";
  var optPx = (v) => /^(auto|none|0px|normal)$/.test(v) || !v ? "" : px(v);
  var PADS = ["padding-top", "padding-right", "padding-bottom", "padding-left"];
  var RADII = ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"];
  var COLORS = { bg: "background-color", st: "border-color", tx: "color" };
  var alphaField = (c, title) => ({
    props: [COLORS[c]],
    icon: "",
    title,
    min: 0,
    max: 100,
    read: (cs) => `${Math.round((rgba(cs.getPropertyValue(COLORS[c])) ?? [0, 0, 0, 1])[3] * 100)}%`,
    css: (v, n) => toHex(colorOf(n, COLORS[c]), v / 100)
  });
  var NF = {
    w: { props: ["width"], icon: txt("W"), title: "Width", min: 0, read: (cs) => px1(cs.width) },
    h: { props: ["height"], icon: txt("H"), title: "Height", min: 0, read: (cs) => px1(cs.height) },
    minw: { props: ["min-width"], icon: txt("W"), title: "Min width", min: 0, optional: true, ph: "Min W", read: (cs) => optPx(cs.minWidth) },
    maxw: { props: ["max-width"], icon: txt("W"), title: "Max width", min: 0, optional: true, ph: "Max W", read: (cs) => optPx(cs.maxWidth) },
    minh: { props: ["min-height"], icon: txt("H"), title: "Min height", min: 0, optional: true, ph: "Min H", read: (cs) => optPx(cs.minHeight) },
    maxh: { props: ["max-height"], icon: txt("H"), title: "Max height", min: 0, optional: true, ph: "Max H", read: (cs) => optPx(cs.maxHeight) },
    gap: { props: ["gap"], icon: I.gapX, title: "Gap between items", min: 0, read: (cs) => px(cs.flexDirection.startsWith("column") ? cs.rowGap : cs.columnGap) },
    ph: { props: ["padding-left", "padding-right"], icon: I.padH, title: "Horizontal padding", min: 0, read: (cs) => same(cs.paddingLeft, cs.paddingRight) },
    pv: { props: ["padding-top", "padding-bottom"], icon: I.padV, title: "Vertical padding", min: 0, read: (cs) => same(cs.paddingTop, cs.paddingBottom) },
    pt: { props: ["padding-top"], icon: I.pt, title: "Top padding", min: 0, read: (cs) => px(cs.paddingTop) },
    pr: { props: ["padding-right"], icon: I.pr, title: "Right padding", min: 0, read: (cs) => px(cs.paddingRight) },
    pb: { props: ["padding-bottom"], icon: I.pb, title: "Bottom padding", min: 0, read: (cs) => px(cs.paddingBottom) },
    pl: { props: ["padding-left"], icon: I.pl, title: "Left padding", min: 0, read: (cs) => px(cs.paddingLeft) },
    op: { props: ["opacity"], icon: I.opacity, title: "Opacity", min: 0, max: 100, read: (cs) => `${Math.round(parseFloat(cs.opacity) * 100)}%`, css: (v) => String(+(v / 100).toFixed(2)) },
    radius: { props: RADII, icon: I.radius, title: "Corner radius", min: 0, read: (cs) => same(cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius) },
    r1: { props: [RADII[0]], icon: I.r1, title: "Top left radius", min: 0, read: (cs) => px(cs.borderTopLeftRadius) },
    r2: { props: [RADII[1]], icon: I.r2, title: "Top right radius", min: 0, read: (cs) => px(cs.borderTopRightRadius) },
    r3: { props: [RADII[2]], icon: I.r3, title: "Bottom right radius", min: 0, read: (cs) => px(cs.borderBottomRightRadius) },
    r4: { props: [RADII[3]], icon: I.r4, title: "Bottom left radius", min: 0, read: (cs) => px(cs.borderBottomLeftRadius) },
    sw: { props: ["border-width"], icon: I.strokeW, title: "Stroke width", min: 0, read: (cs) => px(cs.borderTopWidth) },
    fs: { props: ["font-size"], icon: I.fs, title: "Font size", min: 1, read: (cs) => px(cs.fontSize) },
    lh: { props: ["line-height"], icon: I.lh, title: "Line height", min: 0, read: (cs) => cs.lineHeight === "normal" ? "Auto" : px(cs.lineHeight) },
    ls: { props: ["letter-spacing"], icon: I.ls, title: "Letter spacing", read: (cs) => cs.letterSpacing === "normal" ? "0" : px(cs.letterSpacing) },
    bgA: alphaField("bg", "Fill opacity"),
    stA: alphaField("st", "Stroke opacity"),
    txA: alphaField("tx", "Text color opacity")
  };
  var WEIGHTS = [
    ["100", "Thin"],
    ["200", "Extra Light"],
    ["300", "Light"],
    ["400", "Regular"],
    ["500", "Medium"],
    ["600", "Semi Bold"],
    ["700", "Bold"],
    ["800", "Extra Bold"],
    ["900", "Black"]
  ];
  var esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  var ib = (action, icon, title, on = false) => `<button type="button" class="ep-ib${on ? " on" : ""}" data-action="${action}" title="${esc(title)}">${icon}</button>`;
  var segBtn = (action, v, icon, title, on) => `<button type="button" class="${on ? "on" : ""}" data-action="${action}" data-v="${v}" title="${esc(title)}">${icon}</button>`;
  var row = (...cells) => `<div class="ep-row">${cells.join("")}</div>`;
  var sec = (id, title, body, action = "", kind = "") => `<section class="ep-sec${body ? "" : " ep-empty"}" data-sec="${id}"${kind ? ` data-kind="${kind}"` : ""}><div class="ep-sh"><span>${title}</span>${action}</div>${body}</section>`;
  function field(f, n, cs, extra = "", value) {
    const s = NF[f];
    const icon = f === "gap" && cs.flexDirection.startsWith("column") ? I.gapY : s.icon;
    if (value === void 0 && multi.length > 1) {
      const all = multi.map((m) => s.read(getComputedStyle(m), m));
      if (all.some((v) => v !== all[0])) value = "Mixed";
    }
    return `<div class="ep-f" title="${esc(s.title)}"><span class="ep-ic" data-scrub="${f}">${icon}</span><input data-f="${f}" data-key="f-${f}" value="${esc(value ?? s.read(cs, n))}"${s.ph ? ` placeholder="${s.ph}"` : ""} spellcheck="false" autocomplete="off">${extra}${suggestBtn(f)}</div>`;
  }
  function colorField(c, cs) {
    const raw = cs.getPropertyValue(COLORS[c]);
    const v = rgba(raw) ?? [0, 0, 0, 1];
    const hex = toHex(v, 1).slice(1);
    const has = libHas("colors");
    const tok = has ? matchColor(raw) : null;
    const shown = tok ? tok.c.name : hex.toUpperCase();
    const title = tok ? `${tok.c.name} \xB7 ${tok.lib.name} (${tok.c.value})` : COLORS[c];
    return `<div class="ep-f ep-cf" title="${esc(title)}"><span class="ep-sw"><i style="--c:rgba(${v.join(",")})"></i><input type="color" data-c="${c}" data-key="cp-${c}" value="#${hex}"></span><input data-c="${c}" data-k="hex" data-key="hx-${c}" value="${esc(shown)}"${tok ? ' data-tok="1"' : ""} spellcheck="false" autocomplete="off">${has && !tok ? offDot("This color") : ""}${has ? libBtn("swatches", c, "Colors from your libraries") : ""}</div>`;
  }
  function dropdown(key, options, current, title) {
    const opts2 = options.map(([v, label]) => `<option value="${v}"${v === current ? " selected" : ""}>${esc(label)}</option>`).join("");
    return `<div class="ep-f ep-dd" title="${esc(title)}"><select data-sel="${key}" data-key="dd-${key}">${opts2}</select></div>`;
  }
  var rendering = false;
  var restoring = false;
  var renderAfter = false;
  var renderTimer;
  var queueRender = () => {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(render, 0);
  };
  function render() {
    renderAfter = false;
    clearTimeout(renderTimer);
    if (mode !== "edit") return void panel.classList.remove("on");
    const n = selected;
    if (n && !n.isConnected) return deselect();
    const active = document.activeElement;
    const key = active && panel.contains(active) ? active.dataset.key : void 0;
    const range = active instanceof HTMLInputElement && active.type !== "color" ? [active.selectionStart ?? 0, active.selectionEnd ?? 0] : null;
    const top = panel.scrollTop;
    const cs = n ? getComputedStyle(n) : null;
    rendering = true;
    panel.classList.toggle("ep-wide", view === "components");
    panel.innerHTML = view === "components" ? browserPanel(n) : !n || !cs ? emptyPanel() : head(n) + frameSec(n, cs) + layoutSec(n, cs) + appearanceSec(n, cs) + fillSec(cs) + strokeSec(n, cs) + (multi.every(hasText) ? textSec(n, cs) : "") + (compsOn ? compSec(n) : "") + (libsOn ? libSec() : "") + footer() + popHtml(n);
    rendering = false;
    placePop();
    panel.classList.add("on");
    placePanel();
    panel.scrollTop = top;
    const again = key ? panel.querySelector(`[data-key="${key}"]`) : null;
    if (again) {
      restoring = true;
      again.focus();
      restoring = false;
      if (again instanceof HTMLInputElement && range) again.setSelectionRange(range[0], range[1]);
    }
    paintStatus();
  }
  function emptyPanel() {
    return `<header><div class="ep-title">${I.edit}<b>Edit</b>${ib("exit", I.x, "Leave Edit mode (Esc)")}</div><div class="ep-hint">Select an element</div></header>` + (compsOn ? compSec(null) : "") + (libsOn ? libSec() : "");
  }
  function head(n) {
    if (multi.length > 1) {
      const kinds = [...new Set(multi.map(short))];
      return `<header><div class="ep-title">${I.multi}<b>${multi.length} selected</b>${ib("close", I.x, "Deselect (Esc)")}</div><div class="ep-meta"><span class="ep-sub" title="${esc(kinds.join(", "))}">${esc(kinds.length === 1 ? kinds[0] : `${kinds.length} kinds`)}</span><span class="ep-chip"></span></div></header>`;
    }
    const comp = owners(n).find((o) => !o.library);
    const ctx = compCtx(n);
    const isRoot = ctx?.root === n;
    const main = !!ctx && isMain(ctx.root);
    const modeText = ctx ? main ? `Main component \xB7 ${ctx.list.length} instances` : `Instance ${ctx.index + 1} of ${ctx.list.length}` : "";
    const name = isRoot ? instanceName(n) : comp?.name ?? short(n);
    const sub = comp || isRoot ? short(n) : path(n);
    const inside = ctx ? `<div class="ep-ctx">${main ? I.comp : I.one}<span>${isRoot ? "" : `In ${esc(instanceName(ctx.root))} \xB7 `}${esc(modeText)}</span></div>` : "";
    const scope = ctx ? `<div class="ep-scope ep-seg" title="Where changes go">${segBtn("scope", "one", `${I.one}<span>Instance</span>`, "Change only this instance (styles: a modifier class and its own rule; Delete and wrap: this one only)", !main)}${segBtn("scope", "all", `${I.comp}<span>Main component</span>`, "Change every instance: the shared rule, and Delete / wrap inside it in all instances", main)}</div>` : "";
    return `<header><div class="ep-title${isRoot ? " ep-inst" : ""}">${isRoot ? main ? I.comp : I.one : I.frame}<b title="${esc(name)}">${esc(name)}</b>${ib("close", I.x, "Deselect (Esc)")}</div><div class="ep-meta"><span class="ep-sub" title="${esc(path(n))}">${esc(sub)}</span><span class="ep-chip"></span></div>${inside}${libComp(n)}${scope}</header>`;
  }
  function libComp(n) {
    if (!compsOn) return "";
    const l = linkOf(n);
    if (l) return `<div class="ep-libcomp ep-linked" title="${esc(`Linked to ${l.name} in ${l.libName} (node ${l.nodeId}) \u2014 .element-picker/component-map.json`)}">${I.src_figma}<span>Figma: ${esc(l.name)}</span><em>${esc(l.libName)}</em></div>`;
    const m = matchComponent(n);
    return m ? `<div class="ep-libcomp" title="${esc(m.description ?? `${m.name} in ${m.lib.name}`)}">${I.src_figma}<span>${esc(m.name)}</span><em>${esc(m.lib.name)}</em></div>` : "";
  }
  function sizeSelect(axis, m) {
    const word = axis === "w" ? "width" : "height";
    const o = (v, label) => `<option value="${v}"${v === m ? " selected" : ""}>${label}</option>`;
    return (m === "fixed" ? "" : `<em>${m === "hug" ? "Hug" : "Fill"}</em>`) + `<select class="ep-mode" data-sz="${axis}" data-key="sz-${axis}" title="${axis === "w" ? "Width" : "Height"} sizing">${o("fixed", `Fixed ${word}`)}${o("hug", "Hug contents")}${o("fill", "Fill container")}</select>`;
  }
  function padRows(n, cs) {
    return row(field("ph", n, cs), field("pv", n, cs), ib("pad4", I.sides, "Padding per side", ui.pad4)) + (ui.pad4 ? row(field("pt", n, cs), field("pr", n, cs), "<span></span>") + row(field("pb", n, cs), field("pl", n, cs), "<span></span>") : "");
  }
  function frameSec(n, cs) {
    const mm = ui.minmax || [cs.minWidth, cs.maxWidth, cs.minHeight, cs.maxHeight].some((v) => optPx(v) !== "");
    const wm = sizing(n, "w");
    const hm = sizing(n, "h");
    const r = (v, m) => m === "fixed" ? void 0 : String(Math.round(parseFloat(v) || 0));
    let body = row(field("w", n, cs, sizeSelect("w", wm), r(cs.width, wm)), field("h", n, cs, sizeSelect("h", hm), r(cs.height, hm)), ib("minmax", I.minmax, "Min / max size", mm));
    if (mm) body += row(field("minw", n, cs), field("maxw", n, cs), "<span></span>") + row(field("minh", n, cs), field("maxh", n, cs), "<span></span>");
    if (displayKind(n) === "other") body += padRows(n, cs);
    return sec("frame", "Frame", body);
  }
  var alignIdx = (v) => /center/.test(v) ? 1 : /end|right/.test(v) ? 2 : 0;
  function layoutSec(n, cs) {
    const k = multi.length > 1 && multi.some((m) => displayKind(m) !== displayKind(n)) ? "other" : displayKind(n);
    if (multi.length > 1 && k === "other") {
      const body2 = `<button type="button" class="ep-wide" data-action="wrap" title="Wrap the selection in a new auto-layout frame (Shift+A)">${I.wrapIn}<span>Wrap in auto layout</span><kbd>\u21E7A</kbd></button>`;
      return sec("layout", "Auto layout", body2, ib("wrap", I.plus, "Wrap in auto layout (Shift+A)"), "other");
    }
    if (k === "other") return sec("layout", "Auto layout", "", ib("al-add", I.plus, "Add auto layout (display: flex) \u2014 Shift+A"), "other");
    const grid = k === "grid";
    const col = !grid && cs.flexDirection.startsWith("column");
    const wrap = !grid && cs.flexWrap === "wrap";
    const between = !grid && cs.justifyContent === "space-between";
    const xs = grid ? alignIdx(cs.justifyItems) : col ? alignIdx(cs.alignItems) : alignIdx(cs.justifyContent);
    const ys = grid ? alignIdx(cs.alignItems) : col ? alignIdx(cs.justifyContent) : alignIdx(cs.alignItems);
    const names = ["top", "middle", "bottom"];
    const xnames = ["left", "center", "right"];
    let cells = "";
    for (let i = 0; i < 9; i++) {
      const x = i % 3;
      const y = Math.floor(i / 3);
      const on = between ? col ? x === xs : y === ys : x === xs && y === ys;
      cells += `<button type="button" class="ep-dot${on ? " on" : ""}" data-action="align" data-i="${i}" title="Align ${names[y]} ${xnames[x]}"><i></i><i></i><i></i></button>`;
    }
    const dir = grid ? '<div class="ep-note">CSS grid</div>' : `<div class="ep-seg">${segBtn("dir", "row", I.right, "Horizontal layout (flex-direction: row)", !col && !wrap)}${segBtn("dir", "column", I.down, "Vertical layout (flex-direction: column)", col)}${segBtn("dir", "wrap", I.wrap, "Wrap (flex-wrap: wrap)", wrap)}</div>`;
    const tg = grid ? "" : `<button type="button" class="ep-tg${between ? " on" : ""}" data-action="between" title="justify-content: space-between">${I.between}<span>Space between</span></button>`;
    const body = row(dir, "<span></span>", "<span></span>") + `<div class="ep-row ep-alrow"><div class="ep-al" data-dir="${col ? "col" : "row"}" data-between="${between}" data-y="${ys}" data-x="${xs}">${cells}</div><div class="ep-stack">${field("gap", n, cs)}${tg}</div></div>` + padRows(n, cs);
    return sec("layout", grid ? "Grid layout" : "Auto layout", body, ib("al-remove", I.minus, "Remove auto layout"), k);
  }
  function appearanceSec(n, cs) {
    let body = row(field("op", n, cs), field("radius", n, cs), ib("rad4", I.corners, "Independent corners", ui.rad4));
    if (ui.rad4) body += row(field("r1", n, cs), field("r2", n, cs), "<span></span>") + row(field("r4", n, cs), field("r3", n, cs), "<span></span>");
    return sec("appearance", "Appearance", body);
  }
  function fillSec(cs) {
    const c = rgba(cs.backgroundColor);
    const img = cs.backgroundImage !== "none" ? '<div class="ep-note">+ background image / gradient</div>' : "";
    if (!c || c[3] === 0) return sec("fill", "Fill", img, ib("fill-add", I.plus, "Add fill (background-color)"));
    return sec("fill", "Fill", row(colorField("bg", cs), fieldA("bgA", cs), ib("fill-remove", I.minus, "Remove fill")) + img);
  }
  function fieldA(f, cs) {
    return field(f, selected, cs);
  }
  function strokeSec(n, cs) {
    if (cs.borderTopStyle === "none" || parseFloat(cs.borderTopWidth) === 0) return sec("stroke", "Stroke", "", ib("stroke-add", I.plus, "Add stroke (border)"));
    const styles = ["solid", "dashed", "dotted", "double"].map((s) => [s, s[0].toUpperCase() + s.slice(1)]);
    return sec(
      "stroke",
      "Stroke",
      row(colorField("st", cs), field("stA", n, cs), ib("stroke-remove", I.minus, "Remove stroke")) + row(field("sw", n, cs), dropdown("bs", styles, cs.borderTopStyle, "Stroke style"), "<span></span>")
    );
  }
  function textSec(n, cs) {
    const family = cs.fontFamily.split(",")[0].replace(/["']/g, "").trim();
    const w = String(Math.round(parseFloat(cs.fontWeight) / 100) * 100);
    const ta = /center/.test(cs.textAlign) ? "center" : /right|end/.test(cs.textAlign) ? "right" : cs.textAlign === "justify" ? "justify" : "left";
    const aligns = ["left", "center", "right", "justify"].map((v) => segBtn("ta", v, I[`ta-${v}`], `text-align: ${v}`, ta === v)).join("");
    return sec(
      "text",
      "Text",
      textStyleRow(cs) + `<div class="ep-row"><div class="ep-f ep-ro ep-span2" title="font-family: ${esc(cs.fontFamily)}"><span class="ep-ic">${I.font}</span><span class="ep-val">${esc(family)}</span>${libHas("text") && !fontInLibs(cs) ? offDot("This font") : ""}</div><span></span></div>` + row(dropdown("fw", WEIGHTS, w, "Font weight"), field("fs", n, cs), "<span></span>") + row(field("lh", n, cs), field("ls", n, cs), "<span></span>") + row(colorField("tx", cs), field("txA", n, cs), "<span></span>") + row(`<div class="ep-seg ep-span2">${aligns}</div>`, "<span></span>")
    );
  }
  function footer() {
    return `<footer><div class="ep-status"></div><div class="ep-btns"><button type="button" class="ep-btn" data-action="reset" title="Revert this element's changes, in the page and in the file">Reset</button><button type="button" class="ep-btn ep-pri" data-action="copy" title="Copy a reference with the changes, to paste into Claude">Copy for Claude</button></div></footer>`;
  }
  function hasText(n) {
    return Array.from(n.childNodes).some((c) => c.nodeType === 3 && !!c.textContent?.trim());
  }
  var snap = null;
  var scrub = null;
  function fieldProps(t) {
    if (t.dataset.f) return NF[t.dataset.f]?.props ?? [];
    if (t.dataset.c) return [COLORS[t.dataset.c]];
    return [];
  }
  function takeSnap(t) {
    const n = selected;
    if (!n) return;
    t.dataset.v = t.value;
    snap = { el: t, recs: fieldProps(t).map((p) => [p, edits.get(n)?.get(p)?.to ?? null]) };
  }
  function onFieldFocus(t) {
    if (!(t instanceof HTMLInputElement) || t.type === "color") return;
    takeSnap(t);
    if (!restoring) setTimeout(() => document.activeElement === t && t.select(), 0);
  }
  function onFieldBlur(t) {
    if (rendering || !(t instanceof HTMLInputElement) || t.type === "color" || !(t.dataset.f || t.dataset.c)) return;
    if (t.value !== t.dataset.v) commitField(t, false);
    else t.classList.remove("bad");
    snap = null;
    if (pressing) renderAfter = true;
    else queueRender();
  }
  function blurField() {
    const a = document.activeElement;
    if (a instanceof HTMLElement && panel?.contains(a)) a.blur();
  }
  var pressing = false;
  function onOwnPress(e) {
    pressing = true;
    setTimeout(() => pressing = false, 0);
    window.addEventListener("pointerup", () => setTimeout(() => pressing = false, 0), { once: true, capture: true });
    const tgt = e.target;
    const card = tgt.closest(".ep-card[data-cid]");
    if (card && e.button === 0) cardPress = { cid: card.dataset.cid ?? "", x: e.clientX, y: e.clientY };
    if (e.button === 0 && tgt.closest(`[${ATTR}="panel"] header`) && !tgt.closest("button, input, select, [data-action], [data-scrub]")) {
      const r = panel.getBoundingClientRect();
      panelDrag = { sx: e.clientX, sy: e.clientY, x: r.left, y: r.top, moved: false };
    }
    const sc = tgt.closest("[data-scrub]");
    if (sc && e.button === 0 && selected) return startScrub(e, sc.getAttribute("data-scrub") ?? "");
    blurField();
  }
  function parseField(f, raw, n) {
    const s = NF[f];
    const t = raw.trim();
    if (!t) return s.optional ? "" : null;
    if (f === "lh" && /^auto$/i.test(t)) return "normal";
    const m = /^(-?\d*\.?\d+)\s*(px|%|rem|em|vh|vw|pt)?$/i.exec(t);
    if (m) {
      let v = parseFloat(m[1]);
      if (s.min !== void 0) v = Math.max(s.min, v);
      if (s.max !== void 0) v = Math.min(s.max, v);
      if (s.css) return s.css(v, n);
      return `${+v.toFixed(2)}${m[2]?.toLowerCase() ?? "px"}`;
    }
    return !s.css && typeof CSS !== "undefined" && CSS.supports(s.props[0], t) ? t : null;
  }
  function parseColorInput(raw, n, prop) {
    const t = raw.trim();
    const tok = t && !/^#?[0-9a-f]{3,8}$/i.test(t) ? colorByName(t) : null;
    if (tok) return tokenCss(tok);
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(t);
    if (m) {
      let h = m[1];
      if (h.length === 3) h = h.replace(/./g, (c) => c + c);
      if (h.length === 8) return `#${h.toLowerCase()}`;
      return toHex(rgba(`#${h}`) ?? [0, 0, 0, 1], alphaOf(n, prop));
    }
    return typeof CSS !== "undefined" && CSS.supports("color", t) ? t : null;
  }
  function applyInput(t) {
    const n = selected;
    if (!n) return null;
    if (t.dataset.f) {
      const css = parseField(t.dataset.f, t.value, n);
      return css === null ? null : applyField(n, t.dataset.f, css);
    }
    if (t.dataset.c) {
      const prop = COLORS[t.dataset.c];
      const css = t.type === "color" ? toHex(rgba(t.value) ?? [0, 0, 0, 1], alphaOf(n, prop)) : parseColorInput(t.value, n, prop);
      return css !== null && setStyle(n, prop, css) ? [prop] : null;
    }
    return null;
  }
  function applyField(n, f, css) {
    const props = [...NF[f].props];
    if ((f === "w" || f === "h") && css && mainAxis(n, f) && parseFloat(getComputedStyle(n).flexGrow) > 0) {
      setStyle(n, "flex", "0 0 auto");
      props.push("flex");
    }
    for (const p of NF[f].props) if (!setStyle(n, p, css)) return null;
    return props;
  }
  function onInput(t) {
    if (t instanceof HTMLInputElement && t.dataset.lib) {
      if (t.dataset.lib === "url") libUi.url = t.value;
      else if (t.dataset.lib === "cq") {
        compUi.q = t.value;
        queueRender();
      } else libUi.token = t.value;
      return;
    }
    if (!(t instanceof HTMLInputElement) || !(t.dataset.f || t.dataset.c)) return;
    const ok = applyInput(t) !== null;
    if (t.type === "color") {
      const sw = t.previousElementSibling;
      if (sw && selected) sw.style.setProperty("--c", getComputedStyle(selected).getPropertyValue(COLORS[t.dataset.c ?? ""]));
    } else t.classList.toggle("bad", !ok && t.value.trim() !== "");
    placeSel();
  }
  function onChange(t) {
    if (t instanceof HTMLSelectElement && t.dataset.sel === "cv") {
      compUi.variant[t.dataset.cid ?? ""] = t.value;
      return render();
    }
    if (t instanceof HTMLSelectElement && t.dataset.sel === "clib") {
      compUi.lib = t.value;
      return render();
    }
    const n = selected;
    if (!n) return;
    if (t instanceof HTMLSelectElement) {
      if (t.dataset.sz) commit(n, setSizing(n, t.dataset.sz, t.value));
      else if (t.dataset.sel === "fw") return change(n, { "font-weight": t.value });
      else if (t.dataset.sel === "ts") return t.value ? applyTextStyle(n, t.value) : render();
      else if (t.dataset.sel === "bs") return change(n, { "border-style": t.value });
      render();
      placeSel();
    } else if (t instanceof HTMLInputElement && t.type === "color") {
      const props = applyInput(t);
      if (props) commit(n, props);
      render();
    }
  }
  function commitField(t, rerender = true) {
    const n = selected;
    if (!n) return;
    const props = applyInput(t);
    if (props === null) {
      revertField(t);
      return;
    }
    commit(n, props);
    t.dataset.v = t.value;
    if (rerender) {
      render();
      const again = panel.querySelector(`[data-key="${t.dataset.key}"]`);
      if (again) {
        takeSnap(again);
        again.select();
      }
    }
    placeSel();
  }
  function revertField(t) {
    const n = selected;
    if (n && snap?.el === t) for (const [p, to] of snap.recs) setStyle(n, p, to ?? "");
    t.value = t.dataset.v ?? t.value;
    t.classList.remove("bad");
    placeSel();
  }
  function baseOf(t, n) {
    const v = parseFloat(t.value);
    if (!isNaN(v)) return v;
    const cs = getComputedStyle(n);
    if (t.dataset.f === "lh") return Math.round(parseFloat(cs.fontSize) * 1.2);
    return parseFloat(cs.getPropertyValue(NF[t.dataset.f ?? ""]?.props[0] ?? "")) || 0;
  }
  function setNumber(t, v) {
    const s = NF[t.dataset.f ?? ""];
    if (s.min !== void 0) v = Math.max(s.min, v);
    if (s.max !== void 0) v = Math.min(s.max, v);
    t.value = s.css ? `${+v.toFixed(2)}%` : String(+v.toFixed(2));
    return applyInput(t);
  }
  function nudgeField(t, delta) {
    const n = selected;
    if (!n) return;
    const props = setNumber(t, baseOf(t, n) + delta);
    if (!props) return;
    commit(n, props);
    takeSnap(t);
    t.classList.remove("bad");
    placeSel();
  }
  function startScrub(e, f) {
    const input = panel.querySelector(`input[data-f="${f}"]`);
    if (!input || !selected) return;
    blurField();
    scrub = { f, x: e.clientX, base: baseOf(input, selected), input, moved: false, props: /* @__PURE__ */ new Set() };
    try {
      e.target.setPointerCapture(e.pointerId);
    } catch {
    }
    document.documentElement.classList.add("ep-scrubbing");
  }
  function onScrubMove(e) {
    if (!scrub || !selected) return;
    const d = Math.round(e.clientX - scrub.x);
    if (!d && !scrub.moved) return;
    scrub.moved = true;
    const props = setNumber(scrub.input, scrub.base + d * (e.shiftKey ? 10 : 1));
    props?.forEach((p) => scrub?.props.add(p));
    placeSel();
  }
  function endScrub() {
    const s = scrub;
    scrub = null;
    document.documentElement.classList.remove("ep-scrubbing");
    if (s?.moved && selected) {
      commit(selected, [...s.props]);
      render();
    }
  }
  function change(n, map) {
    const props = [];
    for (const [p, v] of Object.entries(map)) if (setStyle(n, p, v)) props.push(p);
    commit(n, props);
    render();
    placeSel();
  }
  function onAction(a, el2) {
    if (libAction(a, el2)) return;
    if (compAction(a, el2)) return;
    if (pop) pop = null;
    if (a === "close") return deselect();
    if (a === "exit") return setMode("off");
    if (a === "pad4" || a === "rad4" || a === "minmax") {
      ui[a] = !ui[a];
      return render();
    }
    const n = selected;
    if (!n) return;
    const v = el2.dataset.v ?? "";
    const cs = getComputedStyle(n);
    const inline = cs.display.startsWith("inline");
    switch (a) {
      case "reset":
        return multi.slice().forEach(resetNode);
      case "mv-up":
        return moveStep(-1);
      case "mv-down":
        return moveStep(1);
      case "mv-out":
        return moveOut();
      case "dup":
        return void duplicateSelection();
      case "wrap":
        return void wrapSelection();
      case "scope":
        return setScope(compCtx(n)?.root ?? n, v === "one");
      case "copy": {
        const ref = multi.map(describe).join("\n\n");
        collected = [ref];
        if (renderAfter) render();
        return void deliver([ref], [ref]);
      }
      case "dir":
        return change(n, v === "column" ? { "flex-direction": "column", "flex-wrap": "nowrap" } : { "flex-direction": "row", "flex-wrap": v === "wrap" ? "wrap" : "nowrap" });
      case "align":
        return alignAt(n, Number(el2.dataset.i ?? 0));
      case "between": {
        const rec = edits.get(n)?.get("justify-content");
        const off = rec && rec.from !== "space-between" ? rec.from : "flex-start";
        return change(n, { "justify-content": cs.justifyContent === "space-between" ? off : "space-between" });
      }
      case "al-add": {
        const kids2 = Array.from(n.children);
        const stacked = kids2.length > 1 && kids2[1].getBoundingClientRect().top >= kids2[0].getBoundingClientRect().bottom - 1;
        return change(n, { display: inline ? "inline-flex" : "flex", "flex-direction": stacked ? "column" : "row" });
      }
      case "al-remove":
        return change(n, { display: inline ? "inline-block" : "block" });
      case "fill-add":
        return change(n, { "background-color": "#ffffff" });
      case "fill-remove":
        return change(n, { "background-color": "transparent" });
      case "stroke-add":
        return change(n, { "border-width": "1px", "border-style": "solid", "border-color": "#000000" });
      case "stroke-remove":
        return change(n, { "border-style": "none" });
      case "ta":
        return change(n, { "text-align": v });
    }
    if (renderAfter) render();
  }
  function alignAt(n, i) {
    const cs = getComputedStyle(n);
    const x = i % 3;
    const y = Math.floor(i / 3);
    if (displayKind(n) === "grid") {
      const g = ["start", "center", "end"];
      return change(n, { "justify-items": g[x], "align-items": g[y] });
    }
    const V = ["flex-start", "center", "flex-end"];
    const col = cs.flexDirection.startsWith("column");
    const main = col ? y : x;
    const cross = col ? x : y;
    change(n, cs.justifyContent === "space-between" ? { "align-items": V[cross] } : { "justify-content": V[main], "align-items": V[cross] });
  }
  function mainAxis(n, axis) {
    const p = parentOf(n);
    if (!p) return false;
    const pcs = getComputedStyle(p);
    return pcs.display.includes("flex") && axis === "w" === !pcs.flexDirection.startsWith("column");
  }
  function sizing(n, axis) {
    const prop = axis === "w" ? "width" : "height";
    const cs = getComputedStyle(n);
    const p = parentOf(n);
    const pcs = p ? getComputedStyle(p) : null;
    const flex = !!pcs && pcs.display.includes("flex");
    const main = mainAxis(n, axis);
    if (main && parseFloat(cs.flexGrow) > 0) return "fill";
    const v = authored(n, prop);
    if (/^(100%|stretch|-webkit-fill-available)$/.test(v)) return "fill";
    if (/content/.test(v)) return "hug";
    if (v && v !== "auto") return "fixed";
    if (flex && !main) return /normal|stretch/.test(cs.alignSelf === "auto" ? pcs.alignItems : cs.alignSelf) ? "fill" : "hug";
    if (axis === "h" || flex) return "hug";
    if (pcs?.display.includes("grid")) return "fill";
    return /^(inline|table-cell)/.test(cs.display) || /absolute|fixed/.test(cs.position) || cs.cssFloat !== "none" ? "hug" : "fill";
  }
  function setSizing(n, axis, m) {
    const prop = axis === "w" ? "width" : "height";
    const main = mainAxis(n, axis);
    const cs = getComputedStyle(n);
    if (m === "fill") {
      if (main) {
        setStyle(n, "flex", "1 1 0%");
        return ["flex"];
      }
      setStyle(n, prop, "100%");
      return [prop];
    }
    const used = `${px(cs.getPropertyValue(prop))}px`;
    const props = [prop];
    if (main && parseFloat(cs.flexGrow) > 0) {
      setStyle(n, "flex", "0 0 auto");
      props.push("flex");
    }
    setStyle(n, prop, m === "hug" ? "fit-content" : used);
    return props;
  }
  var NO_SHORTCUT = /^(width|height|min-|max-|flex)/;
  function setStyle(node, prop, value) {
    if (!origStyle.has(node)) origStyle.set(node, node.getAttribute("style") ?? "");
    let m = edits.get(node);
    if (!m) edits.set(node, m = /* @__PURE__ */ new Map());
    let rec = m.get(prop);
    if (!rec) {
      rec = { from: getComputedStyle(node).getPropertyValue(prop), inline: node.style.getPropertyValue(prop), priority: node.style.getPropertyPriority(prop), to: null };
      m.set(prop, rec);
    }
    if (!value || !NO_SHORTCUT.test(prop) && sameValue(prop, value, rec.from)) {
      restore(node, prop, rec);
      rec.to = null;
      spread(node, prop, "");
      return true;
    }
    if (typeof CSS !== "undefined" && !CSS.supports(prop, value)) return false;
    node.style.setProperty(prop, value, "important");
    rec.to = value;
    spread(node, prop, value);
    return true;
  }
  function restore(node, prop, rec) {
    if (rec.inline) node.style.setProperty(prop, rec.inline, rec.priority);
    else node.style.removeProperty(prop);
  }
  var scratchEl = null;
  var scratch = () => scratchEl ?? (scratchEl = document.createElement("div"));
  function sameValue(prop, a, b) {
    if (a === b) return true;
    const s = scratch().style;
    s.cssText = "";
    s.setProperty(prop, a);
    const x = s.getPropertyValue(prop);
    s.setProperty(prop, b);
    return x !== "" && x === s.getPropertyValue(prop);
  }
  function displayKind(n) {
    const d = getComputedStyle(n).display;
    return d.includes("flex") ? "flex" : d.includes("grid") ? "grid" : "other";
  }
  var ctx2d = null;
  function parseRgb(v) {
    const h = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(v.trim());
    if (h) {
      const n = (i) => parseInt(h[1].slice(i, i + 2), 16);
      return [n(0), n(2), n(4), h[2] ? parseInt(h[2], 16) / 255 : 1];
    }
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(v.trim());
    if (!m) return null;
    return [+m[1], +m[2], +m[3], m[4] === void 0 ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4]];
  }
  function rgba(v) {
    const direct = parseRgb(v);
    if (direct || !v) return direct;
    ctx2d ?? (ctx2d = document.createElement("canvas").getContext("2d"));
    if (!ctx2d) return null;
    ctx2d.fillStyle = "#000";
    ctx2d.fillStyle = v;
    return parseRgb(String(ctx2d.fillStyle));
  }
  var hex2 = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
  var toHex = (c, a = c[3]) => `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}${a < 1 ? hex2(a * 255) : ""}`;
  var colorOf = (n, prop) => rgba(getComputedStyle(n).getPropertyValue(prop)) ?? [0, 0, 0, 1];
  var alphaOf = (n, prop) => colorOf(n, prop)[3] || 1;
  var ruleCache = null;
  function rulesFor(n, cached = false) {
    if (cached && ruleCache?.n === n) return ruleCache.hits;
    const out = [];
    let order = 0;
    const walk = (sheet, rules, live, grouped, seen) => {
      for (const r of Array.from(rules)) {
        order++;
        if (r instanceof CSSStyleRule) {
          const occ = seen.get(r.selectorText) ?? 0;
          seen.set(r.selectorText, occ + 1);
          const m = live ? bestMatch(n, r.selectorText) : null;
          if (m) out.push({ rule: r, sheet, spec: m.spec, order, occurrence: occ, grouped, matched: m.sel });
        } else if (r instanceof CSSImportRule) {
          if (r.styleSheet) visit(r.styleSheet);
        } else if (r instanceof CSSMediaRule) {
          walk(sheet, r.cssRules, live && matchMedia(r.media.mediaText).matches, true, seen);
        } else if (r instanceof CSSSupportsRule) {
          walk(sheet, r.cssRules, live && CSS.supports(r.conditionText), true, seen);
        } else if ("cssRules" in r && !(r instanceof CSSKeyframesRule)) {
          walk(sheet, r.cssRules, live, true, seen);
        }
      }
    };
    const visit = (sheet) => {
      const owner = sheet.ownerNode;
      if (owner?.nodeType === 1 && owner.hasAttribute(ATTR)) return;
      try {
        walk(sheet, sheet.cssRules, true, false, /* @__PURE__ */ new Map());
      } catch {
      }
    };
    for (const s of Array.from(document.styleSheets)) visit(s);
    for (const s of document.adoptedStyleSheets ?? []) visit(s);
    const root = n.getRootNode();
    if (root instanceof ShadowRoot) {
      for (const s of Array.from(root.styleSheets)) visit(s);
      for (const s of root.adoptedStyleSheets ?? []) visit(s);
    }
    ruleCache = { n, hits: out };
    return out;
  }
  var USER_ACTION = /:(hover|active|focus|focus-visible|focus-within|visited|target)\b/i;
  function bestMatch(n, selectorText) {
    let best = null;
    for (const part of splitList(selectorText)) {
      if (USER_ACTION.test(part)) continue;
      let ok = false;
      try {
        ok = n.matches(part);
      } catch {
      }
      if (!ok) continue;
      const spec = specificity(part);
      if (!best || spec > best.spec) best = { spec, sel: part.trim() };
    }
    return best;
  }
  function splitList(sel) {
    const out = [];
    let depth = 0;
    let cur = "";
    for (const c of sel) {
      if (c === "(" || c === "[") depth++;
      else if (c === ")" || c === "]") depth--;
      if (c === "," && depth === 0) {
        out.push(cur);
        cur = "";
      } else cur += c;
    }
    out.push(cur);
    return out.map((s) => s.trim()).filter(Boolean);
  }
  function specificity(s) {
    let a = 0;
    let b = 0;
    let c = 0;
    const ident = (j) => {
      while (j < s.length && (/[\w-]/.test(s[j]) || s.charCodeAt(j) > 127 || s[j] === "\\")) j += s[j] === "\\" ? 2 : 1;
      return j;
    };
    const close = (j) => {
      let d = 0;
      for (; j < s.length; j++) {
        if (s[j] === "(") d++;
        else if (s[j] === ")" && --d === 0) return j;
      }
      return s.length;
    };
    const addMax = (list) => {
      const m = Math.max(0, ...splitList(list).map(specificity));
      a += Math.floor(m / 1e6);
      b += Math.floor(m / 1e3) % 1e3;
      c += m % 1e3;
    };
    for (let i = 0; i < s.length; ) {
      const ch = s[i];
      if (ch === "#") {
        a++;
        i = ident(i + 1);
      } else if (ch === ".") {
        b++;
        i = ident(i + 1);
      } else if (ch === "[") {
        b++;
        const e = s.indexOf("]", i);
        i = e < 0 ? s.length : e + 1;
      } else if (ch === ":") {
        const element = s[i + 1] === ":";
        const st2 = element ? i + 2 : i + 1;
        const e = ident(st2);
        const name = s.slice(st2, e).toLowerCase();
        i = e;
        let arg = null;
        if (s[i] === "(") {
          const end = close(i);
          arg = s.slice(i + 1, end);
          i = end + 1;
        }
        if (element || /^(before|after|first-line|first-letter)$/.test(name)) c++;
        else if (name === "where") continue;
        else if (/^(is|not|has|matches|-webkit-any)$/.test(name) && arg !== null) addMax(arg);
        else {
          b++;
          const of = arg && /^nth-(last-)?child$/.test(name) ? /\sof\s(.+)$/i.exec(arg) : null;
          if (of) addMax(of[1]);
        }
      } else if (/[a-zA-Z_]/.test(ch) || s.charCodeAt(i) > 127) {
        c++;
        i = ident(i);
      } else i++;
    }
    return a * 1e6 + b * 1e3 + c;
  }
  var SHORTHANDS = {
    padding: PADS,
    "border-radius": RADII,
    gap: ["row-gap", "column-gap"],
    flex: ["flex-grow", "flex-shrink", "flex-basis"],
    "flex-flow": ["flex-direction", "flex-wrap"],
    background: ["background-color"],
    font: ["font-size", "font-weight", "line-height", "font-family"],
    "place-items": ["align-items", "justify-items"],
    "place-content": ["align-content", "justify-content"],
    border: ["border-top-width", "border-top-style", "border-top-color"],
    "border-top": ["border-top-width", "border-top-style", "border-top-color"],
    "border-width": ["border-top-width"],
    "border-style": ["border-top-style"],
    "border-color": ["border-top-color"]
  };
  var REP = { gap: "column-gap", "border-color": "border-top-color", "border-width": "border-top-width", "border-style": "border-top-style", flex: "flex-grow" };
  var namesFor = (prop) => {
    const long = REP[prop] ?? prop;
    return [long, ...Object.keys(SHORTHANDS).filter((s) => SHORTHANDS[s].includes(long))];
  };
  var targetKey = (t) => `${t.file}|${t.styleIndex ?? ""}|${t.selector}|${t.occurrence}`;
  function locate(n, prop) {
    const names = namesFor(prop);
    const orig = origStyle.get(n) ?? n.getAttribute("style") ?? "";
    if (orig) {
      const s = scratch();
      s.setAttribute("style", orig);
      if (names.some((p) => s.style.getPropertyValue(p))) return { why: "it is set by the inline style attribute" };
    }
    const hits = rulesFor(n);
    let best = null;
    let bestImp = false;
    for (const h of hits) {
      const set = names.filter((p) => h.rule.style.getPropertyValue(p));
      if (!set.length) continue;
      const imp = set.some((p) => h.rule.style.getPropertyPriority(p) === "important");
      if (!best || +imp > +bestImp || imp === bestImp && (h.spec > best.spec || h.spec === best.spec && h.order > best.order)) {
        best = h;
        bestImp = imp;
      }
    }
    const use = (h, added) => {
      if (isUtility(h.matched)) return { why: `it comes from the utility class ${h.matched}` };
      const src = sourceOf(h.sheet);
      if (!src) return { why: "its rule comes from a style injected by JavaScript (CSS-in-JS, CSS modules or a shadow root)" };
      return { target: { ...src, selector: h.rule.selectorText, occurrence: h.occurrence }, added };
    };
    if (best) return use(best, false);
    const own = hits.filter((h) => !h.grouped && byClass(n, h.matched) && !isUtility(h.matched));
    own.sort((x, y) => x.spec - y.spec || x.order - y.order);
    const pick = own[own.length - 1];
    return pick ? use(pick, true) : { why: "no CSS rule to write to" };
  }
  function byClass(n, sel) {
    const last = sel.replace(/\([^)]*\)/g, "()").split(/[\s>+~]+/).filter(Boolean).pop() ?? "";
    return (last.match(/\.-?[_a-zA-Z][\w-]*/g) ?? []).some((c) => n.classList.contains(c.slice(1)));
  }
  var tailwind = null;
  var BARE = /* @__PURE__ */ new Set(["flex", "grid", "block", "inline", "inline-flex", "inline-block", "hidden", "contents", "relative", "absolute", "fixed", "sticky", "static", "truncate", "italic", "uppercase", "lowercase", "capitalize", "underline", "container", "border", "rounded", "shadow", "grow", "shrink", "visible", "invisible"]);
  function isUtility(sel) {
    const m = /^\.((?:\\.|[\w-])+)$/.exec(sel.trim());
    if (!m) return /\\[:/[\]]/.test(sel);
    const c = m[1];
    if (c.includes("\\")) return true;
    const util = /^-?(p[xytrbl]?|m[xytrbl]?|gap(-[xy])?|space-[xy]|[wh]|min-[wh]|max-[wh]|size|text|font|leading|tracking|bg|border(-[xytrbl])?|rounded(-[a-z]+)?|opacity|items|justify|self|content|place-[a-z]+|basis|grow|shrink|order|col(-span)?|row(-span)?|inset(-[xy])?|top|left|right|bottom|z|shadow|ring|outline|flex|grid-cols|grid-rows|overflow(-[xy])?|object|aspect|whitespace|line-clamp)-(\d|\[|px$|full$|auto$|screen$|none$|(xs|sm|md|lg|\d?xl)$|center$|start$|end$|between$|around$|evenly$|stretch$|baseline$|normal$|bold$|semibold$|medium$|light$|thin$|white$|black$|transparent$|current$|hidden$|wrap$|nowrap$|row$|col$|column$|[a-z]+-\d{2,3}$)/;
    if (util.test(c)) return true;
    if (tailwind === null) {
      tailwind = false;
      try {
        for (const s of Array.from(document.styleSheets)) {
          if (Array.from(s.cssRules).slice(0, 400).some((r) => r.cssText.includes("--tw-"))) tailwind = true;
        }
      } catch {
      }
    }
    return tailwind && BARE.has(c);
  }
  function sourceOf(sheet) {
    if (sheet.href) {
      try {
        return { file: new URL(sheet.href).pathname };
      } catch {
        return null;
      }
    }
    const owner = sheet.ownerNode;
    if (!(owner instanceof HTMLStyleElement) || owner.getRootNode() !== document) return null;
    const vite = owner.getAttribute("data-vite-dev-id");
    if (vite) {
      const f = vite.split("?")[0];
      return /\.css$/i.test(f) && !/\.module\.css$/i.test(f) ? { file: f, fsPath: true } : null;
    }
    if (["data-styled", "data-emotion", "data-jss", "data-styled-components"].some((a) => owner.hasAttribute(a))) return null;
    return { file: location.pathname, styleIndex: pageStyles().indexOf(owner) };
  }
  function authored(n, prop) {
    const rec = edits.get(n)?.get(prop);
    if (rec?.to) return rec.to;
    const orig = origStyle.get(n) ?? n.getAttribute("style") ?? "";
    if (orig) {
      const s = scratch();
      s.setAttribute("style", orig);
      const v2 = s.style.getPropertyValue(prop);
      if (v2) return v2;
    }
    let best = null;
    let v = "";
    for (const h of rulesFor(n, true)) {
      const x = h.rule.style.getPropertyValue(prop);
      if (x && (!best || h.spec > best.spec || h.spec === best.spec && h.order > best.order)) {
        best = h;
        v = x;
      }
    }
    return v;
  }
  var firstPrev = /* @__PURE__ */ new Map();
  var writes = /* @__PURE__ */ new Map();
  var savedAt = /* @__PURE__ */ new Map();
  var pending = /* @__PURE__ */ new Map();
  var applyUrl;
  var applyCheckedAt = 0;
  var applyProbe = null;
  var queue = Promise.resolve();
  var enqueue = (fn) => queue = queue.then(fn, fn);
  function applyEndpoint() {
    if (opts.apply === false) return Promise.resolve(null);
    if (applyUrl || applyUrl === null && Date.now() - applyCheckedAt < 3e4) return Promise.resolve(applyUrl);
    return applyProbe ?? (applyProbe = (async () => {
      let found = null;
      for (const u of typeof opts.apply === "string" ? [opts.apply] : DEFAULT_APPLY) {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 1500);
        try {
          const res = await fetch(u, { signal: ctl.signal, cache: "no-store" });
          if ((await res.json())?.apply) found = u;
        } catch {
        } finally {
          clearTimeout(timer);
        }
        if (found) break;
      }
      applyUrl = found;
      applyCheckedAt = Date.now();
      applyProbe = null;
      paintStatus();
      return found;
    })());
  }
  var flushTimer;
  function commit(n, props) {
    if (!props.length) return;
    for (const m of n === selected && multi.length > 1 ? multi : [n]) {
      let s = pending.get(m);
      if (!s) pending.set(m, s = /* @__PURE__ */ new Set());
      for (const p of props) s.add(p);
    }
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flushSoon, 350);
  }
  function flushSoon() {
    clearTimeout(flushTimer);
    flushTimer = void 0;
    if (pending.size) enqueue(flushAll);
  }
  async function post(url, body) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json().catch(() => null);
      return j && typeof j.ok === "boolean" ? j : { ok: false, reason: `the apply server answered ${res.status}` };
    } catch {
      applyUrl = void 0;
      return { ok: false, reason: "the apply server is not reachable" };
    }
  }
  var PREVIEW = (why) => `Preview only \u2014 ${why}. Copy for Claude to apply it.`;
  var FAMILY = Object.fromEntries([...PADS.map((p) => [p, "padding"]), ...RADII.map((p) => [p, "border-radius"])]);
  function composeFamily(n, fam) {
    const cs = getComputedStyle(n);
    const v = (fam === "padding" ? PADS : RADII).map((p) => cs.getPropertyValue(p));
    if (v.some((x) => /\s/.test(x.trim()))) return null;
    const [t, r, b, l] = v;
    return r !== l ? v.join(" ") : t !== b ? `${t} ${r} ${b}` : t === r ? t : `${t} ${r}`;
  }
  var savedTo = /* @__PURE__ */ new Map();
  var getSaved = (n, p) => savedTo.get(n)?.get(p) ?? null;
  function setSaved(n, p, v) {
    let m = savedTo.get(n);
    if (!m) savedTo.set(n, m = /* @__PURE__ */ new Map());
    m.set(p, v);
  }
  async function flushAll() {
    const nodes = [...pending.keys()];
    if (!nodes.length) return;
    const url = await applyEndpoint();
    const steps = [];
    const added = [];
    const extra = [];
    let writes2 = 0;
    for (const n of nodes) writes2 += await flushNode(n, url, steps, added, extra);
    if (!writes2) return;
    pushHistory({
      label: "style change",
      steps: writes2,
      undo: () => {
        withoutSpread(() => steps.forEach((x) => (setStyle(x.n, x.prop, x.before ?? ""), setSaved(x.n, x.prop, x.before))));
        for (const [k] of added) firstPrev.delete(k);
        extra.forEach((x) => x.undo());
      },
      redo: () => {
        withoutSpread(() => steps.forEach((x) => (setStyle(x.n, x.prop, x.after ?? ""), setSaved(x.n, x.prop, x.after))));
        for (const [k, v] of added) firstPrev.set(k, v);
        extra.forEach((x) => x.redo());
      }
    });
  }
  async function flushNode(n, url, steps, added, extra) {
    const props = [...pending.get(n) ?? []];
    pending.delete(n);
    if (!props.length) return 0;
    if (!url) {
      setStatus("preview", PREVIEW(opts.apply === false ? "saving is turned off" : "the apply server isn't running"), "Preview only");
      return 0;
    }
    const m = edits.get(n);
    const step = (prop) => {
      if (steps.some((x) => x.n === n && x.prop === prop)) return;
      const after = m?.get(prop)?.to ?? null;
      steps.push({ n, prop, before: getSaved(n, prop), after });
      setSaved(n, prop, after);
    };
    if (isOne(n) && !modifiers.has(n)) return addModifier(n, url, props, step, added, extra);
    const groups = /* @__PURE__ */ new Map();
    const add = (t, d) => {
      const k = targetKey(t);
      let g = groups.get(k);
      if (!g) groups.set(k, g = { target: t, decls: [] });
      const dup = g.decls.find((x) => x.prop === d.prop);
      if (dup) dup.edits.push(...d.edits);
      else g.decls.push(d);
    };
    const why = [];
    const w = writes.get(n);
    for (const prop of props) {
      const rec = m?.get(prop);
      if (!rec) continue;
      if (rec.to === null) {
        const refs = w?.get(prop) ?? [];
        if (!refs.length) continue;
        const shared = refs.some((r) => [...w?.entries() ?? []].some(([p2, l2]) => p2 !== prop && m?.get(p2)?.to != null && l2.some((x) => x.key === r.key && x.actual === r.actual)));
        if (!shared) {
          for (const r of refs) {
            const k2 = `${r.key}
${r.actual}`;
            if (!firstPrev.has(k2)) continue;
            const prev = firstPrev.get(k2);
            add(r.target, prev == null ? { prop: r.actual, remove: true, edits: [prop], revert: true } : { prop: r.actual, value: prev, edits: [prop], revert: true });
          }
          continue;
        }
      }
      const mod = isOne(n) ? modifiers.get(n) : void 0;
      const loc = mod ? { target: mod.target, added: true } : locate(n, prop);
      if ("why" in loc) {
        why.push(loc.why);
        continue;
      }
      const fam = FAMILY[prop];
      const composed = loc.added && fam ? composeFamily(n, fam) : null;
      if (composed) add(loc.target, { prop: fam, value: composed, edits: [prop] });
      else add(loc.target, { prop, value: rec.to ?? rec.from, edits: [prop] });
    }
    if (!groups.size) {
      if (why.length) setStatus("preview", PREVIEW(why[0]), "Preview only");
      return 0;
    }
    setStatus("saving", "Saving\u2026");
    let saved = "";
    let err = "";
    let count = 0;
    for (const g of groups.values()) {
      const res = await post(url, { ...g.target, decls: g.decls.map((d) => d.remove ? { prop: d.prop, remove: true } : { prop: d.prop, value: d.value }) });
      if (!res.ok) {
        err = res.reason ?? "unknown error";
        continue;
      }
      count += res.writes ?? 1;
      const where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
      saved || (saved = where);
      g.decls.forEach((d, i) => {
        const k2 = record(n, g.target, d, res.changes?.[i], where);
        if (k2) added.push([k2, firstPrev.get(k2) ?? null]);
        d.edits.forEach(step);
      });
      if (!isOne(n)) flashMatches(g.target.selector);
    }
    if (err) setStatus("error", `Not saved \u2014 ${err}. Copy for Claude to apply it.`, "Not saved");
    else if (why.length) setStatus("preview", PREVIEW(why[0]) + (saved ? ` Other changes saved to ${saved}.` : ""), "Preview only");
    else setStatus("saved", `Saved to ${saved} \u2713`);
    return count;
  }
  function record(n, target, d, change2, where) {
    if (!change2) return null;
    const key = targetKey(target);
    const k2 = `${key}
${change2.actual}`;
    if (d.revert) {
      firstPrev.delete(k2);
      for (const e of d.edits) {
        writes.get(n)?.delete(e);
        savedAt.get(n)?.delete(e);
      }
      return null;
    }
    const first = !firstPrev.has(k2);
    if (first) firstPrev.set(k2, change2.previous);
    let w = writes.get(n);
    if (!w) writes.set(n, w = /* @__PURE__ */ new Map());
    let s = savedAt.get(n);
    if (!s) savedAt.set(n, s = /* @__PURE__ */ new Map());
    for (const e of d.edits) {
      const list = w.get(e) ?? [];
      if (!list.some((r) => r.key === key && r.actual === change2.actual)) list.push({ key, target, actual: change2.actual });
      w.set(e, list);
      s.set(e, where);
    }
    return first ? k2 : null;
  }
  function resetNode(n) {
    const m = edits.get(n);
    const steps = [];
    if (m) {
      for (const [p, rec] of m) {
        steps.push({ n, prop: p, before: rec.to, after: null });
        restore(n, p, rec);
        rec.to = null;
        mirror(n, p, "");
      }
    }
    pending.delete(n);
    enqueue(() => revertAll(n, steps));
    render();
    placeSel();
    flash("Reset.");
  }
  async function revertAll(n, steps) {
    const w = writes.get(n);
    const s = savedAt.get(n);
    writes.delete(n);
    savedAt.delete(n);
    const saved = steps.map((x) => [x.prop, getSaved(n, x.prop)]);
    steps.forEach((x) => setSaved(n, x.prop, null));
    const groups = /* @__PURE__ */ new Map();
    const dropped = [];
    for (const r of w ? [...w.values()].flat() : []) {
      const k2 = `${r.key}
${r.actual}`;
      if (!firstPrev.has(k2)) continue;
      const prev = firstPrev.get(k2) ?? null;
      dropped.push([k2, prev]);
      firstPrev.delete(k2);
      let g = groups.get(r.key);
      if (!g) groups.set(r.key, g = { target: r.target, decls: [] });
      g.decls.push(prev == null ? { prop: r.actual, remove: true } : { prop: r.actual, value: prev });
    }
    const url = await applyEndpoint();
    if (!url || !groups.size) return;
    let where = "";
    let err = "";
    let count = 0;
    for (const g of groups.values()) {
      const res = await post(url, { ...g.target, decls: g.decls });
      if (res.ok) {
        where || (where = `${(res.file ?? "").split("/").pop()}:${res.line}`);
        count += res.writes ?? 1;
      } else err = res.reason ?? "unknown error";
    }
    if (err) setStatus("error", `Reset not saved \u2014 ${err}`, "Not saved");
    else setStatus("saved", `Reverted in ${where} \u2713`);
    if (!count) return;
    pushHistory({
      label: "reset",
      steps: count,
      undo: () => {
        if (w) writes.set(n, w);
        if (s) savedAt.set(n, s);
        for (const [k, v] of dropped) firstPrev.set(k, v);
        withoutSpread(() => steps.forEach((x) => setStyle(n, x.prop, x.before ?? "")));
        saved.forEach(([p, v]) => setSaved(n, p, v));
      },
      redo: () => {
        writes.delete(n);
        savedAt.delete(n);
        for (const [k] of dropped) firstPrev.delete(k);
        withoutSpread(() => steps.forEach((x) => setStyle(n, x.prop, "")));
        saved.forEach(([p]) => setSaved(n, p, null));
      }
    });
  }
  var st = { kind: "idle", chip: "", text: "" };
  var stTimer;
  function setStatus(kind, text, chip = text) {
    st = { kind, chip, text };
    clearTimeout(stTimer);
    if (kind === "saved") stTimer = setTimeout(() => (st = { ...st, kind: "idle", chip: "" }, paintStatus()), 4e3);
    paintStatus();
  }
  function paintStatus() {
    if (!panel?.classList.contains("on")) return;
    const chip = panel.querySelector(".ep-chip");
    const line2 = panel.querySelector(".ep-status");
    const idleChip = applyUrl ? "Auto-save" : applyUrl === null ? "Preview" : "";
    const idleText = applyUrl ? "" : applyUrl === null ? "Preview only \u2014 apply server not running." : "";
    if (chip) {
      chip.dataset.s = st.kind === "idle" ? applyUrl ? "live" : "idle" : st.kind;
      chip.textContent = st.chip || idleChip;
      chip.title = st.text || idleText;
      chip.hidden = !chip.textContent;
    }
    if (line2) {
      line2.dataset.s = st.kind;
      line2.textContent = st.text || idleText;
    }
  }
  function owners(node) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const push = (o) => {
      if (o.file) o.file = cleanPath(o.file);
      const key = `${o.name}|${o.file ?? ""}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(o);
      }
    };
    for (let n = node; n && n !== document.body; n = parentOf(n)) {
      const t = n.tagName.toLowerCase();
      const any = n;
      const src = n.getAttribute("data-source") ?? n.getAttribute("data-source-file");
      const comp = n.getAttribute("data-component");
      if (src || comp) push({ name: comp ?? src.split("/").pop(), file: src ?? void 0 });
      const known = opts.componentFiles?.[t];
      if (known) push({ name: known.name, file: known.file, tag: t });
      else if (opts.libraryPrefixes?.some((p) => t.startsWith(p))) push({ name: t, tag: t, library: true });
      else if (t.includes("-") && typeof customElements !== "undefined" && customElements.get(t)) {
        push({ name: customElements.get(t).name || t, tag: t });
      }
      const vue = any.__vueParentComponent;
      if (vue?.type) push({ name: vue.type.__name || vue.type.name || "Anonymous", file: vue.type.__file });
      const svelte = any.__svelte_meta;
      if (svelte?.loc?.file) push({ name: svelte.loc.file.split("/").pop().replace(/\.svelte$/, ""), file: `${svelte.loc.file}:${svelte.loc.line}` });
      const fiberKey = Object.keys(n).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
      if (fiberKey && n === node) {
        for (let f = any[fiberKey]; f; f = f.return) {
          if (typeof f.type !== "function" && typeof f.type?.render !== "function") continue;
          const type = typeof f.type === "function" ? f.type : f.type.render;
          const name = f.type.displayName || type.displayName || type.name || "Anonymous";
          const file = f._debugSource ? `${f._debugSource.fileName}:${f._debugSource.lineNumber}` : fromStack(f._debugStack?.stack);
          push({ name, file });
        }
      }
    }
    return out;
  }
  function fromStack(stack) {
    if (!stack) return void 0;
    for (const line2 of stack.split("\n").slice(1)) {
      const m = /((?:https?|file|webpack-internal|rsc):\/\/\S+?):(\d+):\d+\)?$/.exec(line2.trim());
      if (!m) continue;
      const url = m[1];
      if (/node_modules|react-dom|react-jsx|jsx-dev-runtime|\/chunks?\/|\.vite\/deps|next\/dist|_next\/static/.test(url)) continue;
      return `${url}:${m[2]}`;
    }
    return void 0;
  }
  function cleanPath(file) {
    let f = file.replace(/^webpack-internal:\/\/\/(\([^)]*\)\/)?/, "").replace(/^rsc:\/\/[^/]+\/[^/]+\//, "");
    f = f.replace(/^file:\/\//, "").replace(/^https?:\/\/[^/]+\//, "").replace(/\?[^:]*(?=(:\d+)?$)/, "").replace(/^\.\//, "");
    if (opts.rootPrefix && f.startsWith(opts.rootPrefix)) f = f.slice(opts.rootPrefix.length).replace(/^\//, "");
    return decodeURIComponent(f);
  }
  function describe(node) {
    const r = node.getBoundingClientRect();
    const cs = getComputedStyle(node);
    const own = owners(node);
    const app = own.filter((o) => !o.library);
    const lib = own.find((o) => o.library);
    const parent = parentOf(node);
    const lines = ["[UI element]", `Element: ${open(node)}${textOf(node)}`];
    if (lib && own[0] === lib) lines.push(`Library component: ${lib.tag}`);
    if (app[0]) lines.push(`Component: ${app[0].name}${app[0].tag ? ` <${app[0].tag}>` : ""}${app[0].file ? ` \u2014 ${app[0].file}` : ""}`);
    if (app.length > 1) lines.push(`Inside: ${app.slice(1, 4).map((o) => o.name + (o.file ? ` (${o.file})` : "")).join(" \u203A ")}`);
    lines.push(`Path: ${path(node)}`);
    lines.push(`Page: ${location.pathname}${location.hash}`);
    lines.push(`Size: ${Math.round(r.width)}\xD7${Math.round(r.height)} at x=${Math.round(r.left)}, y=${Math.round(r.top)} (window ${innerWidth}\xD7${innerHeight})`);
    lines.push(
      `Styles: font ${cs.fontSize}/${cs.lineHeight} ${cs.fontWeight} \xB7 color ${cs.color} \xB7 background ${cs.backgroundColor} \xB7 padding ${cs.padding} \xB7 margin ${cs.margin} \xB7 radius ${cs.borderRadius} \xB7 display ${cs.display}`
    );
    const sizing2 = [`width ${cs.width} (min ${cs.minWidth}, max ${cs.maxWidth})`, `height ${cs.height} (min ${cs.minHeight}, max ${cs.maxHeight})`, `box-sizing ${cs.boxSizing}`];
    const parentKind = parent ? displayKind(parent) : "other";
    if (parentKind === "flex") sizing2.push(`flex ${cs.flex}`, `align-self ${cs.alignSelf}`);
    if (parentKind === "grid") sizing2.push(`grid-area ${cs.gridArea}`, `align-self ${cs.alignSelf}`);
    sizing2.push(`position ${cs.position}`, `overflow ${cs.overflow}`, `border ${cs.borderWidth} ${cs.borderStyle}`);
    lines.push(`Box: ${sizing2.join(" \xB7 ")}`);
    if (displayKind(node) !== "other") lines.push(`As container: ${containerOf(node)}`);
    if (parent && parent !== document.documentElement) {
      const pr = parent.getBoundingClientRect();
      const pcs = getComputedStyle(parent);
      const extra = [`${parent.children.length} children`, `width ${Math.round(pr.width)}px`, `padding ${pcs.padding}`, `overflow ${pcs.overflow}`];
      lines.push(`Parent: ${short(parent)} \u2014 ${containerOf(parent)} \xB7 ${extra.join(" \xB7 ")}`);
    }
    const changes = [];
    for (const [label, n] of [["this element", node], [`parent ${parent ? short(parent) : ""}`, parent]]) {
      const list = n ? [...edits.get(n) ?? []].filter(([, rec]) => rec.to !== null) : [];
      if (!n || !list.length) continue;
      const at = savedAt.get(n);
      changes.push(`  ${label}: ${list.map(([p, rec]) => `${p} ${rec.from} \u2192 ${rec.to}${at?.get(p) ? ` (already saved to ${at.get(p)})` : ""}`).join(" \xB7 ")}`);
    }
    if (changes.length) lines.push("Layout changes tried live in the browser \u2014 make them in source (Size/Styles above are with the changes):", ...changes);
    return lines.join("\n");
  }
  function containerOf(n) {
    const cs = getComputedStyle(n);
    const parts = [`display ${cs.display}`];
    const kind = displayKind(n);
    if (kind === "flex") parts.push(`direction ${cs.flexDirection}`, `wrap ${cs.flexWrap}`, `gap ${cs.gap}`, `justify ${cs.justifyContent}`, `align ${cs.alignItems}`);
    if (kind === "grid") parts.push(`columns ${cs.gridTemplateColumns}`, `rows ${cs.gridTemplateRows}`, `gap ${cs.gap}`, `justify ${cs.justifyItems}`, `align ${cs.alignItems}`);
    return parts.join(" \xB7 ");
  }
  function open(node) {
    const cls = typeof node.className === "string" ? node.className.trim().replace(/\s+/g, " ") : "";
    const attrs = [cls ? `class="${cls}"` : "", ...KEPT_ATTRS.filter((a) => node.hasAttribute(a)).map((a) => `${a}="${node.getAttribute(a)}"`)].filter(Boolean);
    return `<${node.tagName.toLowerCase()}${attrs.length ? " " + attrs.join(" ") : ""}>`;
  }
  function textOf(node) {
    const text = (node.innerText || node.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ");
    return text ? ` "${text.length > 80 ? text.slice(0, 80) + "\u2026" : text}"` : "";
  }
  function short(node) {
    const cls = typeof node.className === "string" ? node.className.trim().split(/\s+/).filter((c) => c && !c.startsWith("ng-")).slice(0, 3) : [];
    return node.tagName.toLowerCase() + cls.map((c) => "." + c).join("");
  }
  function path(node) {
    const parts = [];
    for (let n = node; n && n !== document.body && parts.length < 8; n = parentOf(n)) {
      parts.unshift(short(n));
      if (n !== node && opts.componentFiles?.[n.tagName.toLowerCase()]) break;
    }
    return parts.join(" > ");
  }
  async function deliver(fresh, all) {
    const n = all.length;
    if (opts.bridge && Date.now() >= bridgeRetryAt) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 1500);
      try {
        const res = await fetch(`${(typeof opts.bridge === "string" ? opts.bridge : DEFAULT_BRIDGE).replace(/\/$/, "")}/pick`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: fresh.join("\n\n"), page: location.href }),
          signal: ctl.signal
        });
        if (res.ok) {
          copy(all.join("\n\n"));
          flash(`Sent to Claude${n > 1 ? ` (${n} elements)` : ""} and copied. Type your message, or paste to see it first.`);
          return;
        }
      } catch {
      } finally {
        clearTimeout(timer);
      }
      bridgeRetryAt = Date.now() + 3e4;
    }
    copy(all.join("\n\n"));
    flash(n > 1 ? `Copied ${n} elements. Paste them into the chat.` : "Copied. Paste it into the chat.");
  }
  function copy(text) {
    navigator.clipboard?.writeText(text).catch(() => fallbackCopy(text)) ?? fallbackCopy(text);
  }
  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute(ATTR, "clip");
    ta.style.cssText = "position:fixed;opacity:0;";
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  var toastTimer;
  function flash(msg) {
    toast.textContent = msg;
    toast.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("on"), 2600);
  }
  function isOwn(t) {
    return t instanceof Element && !!t.closest(`[${ATTR}]`);
  }
  function isControl(t) {
    return isOwn(t) && !!t.closest("input, select, textarea");
  }
  function el(name, role) {
    const n = document.createElement(name);
    n.setAttribute(ATTR, role);
    n.setAttribute("data-ep-theme", theme);
    return n;
  }
  function paintToggleUi() {
    const t = toggle.querySelector('[data-ui="theme"]');
    const pb = toggle.querySelector('[data-ui="collapse"]');
    if (t) {
      t.innerHTML = theme === "dark" ? I.sun : I.moon;
      t.title = theme === "dark" ? "Light theme" : "Dark theme";
      t.setAttribute("aria-label", t.title);
    }
    if (pb) {
      pb.innerHTML = I.collapse;
      pb.title = "Collapse the picker to one button (Alt+Shift+H) \u2014 Edit keeps working";
      pb.setAttribute("aria-label", pb.title);
    }
    document.documentElement.classList.toggle("ep-collapsed", collapsed);
    const sg = segment();
    fab.innerHTML = sg === "pick" ? I.pick : sg === "components" ? I.comps : I.edit;
    fab.dataset.mode = sg;
    fab.title = `Show the element picker (Alt+Shift+H)${sg === "off" ? "" : ` \u2014 ${sg === "pick" ? "Pick" : sg === "edit" ? "Edit" : "Components"} is on`}`;
    fab.setAttribute("aria-label", fab.title);
  }
  function setTheme(next) {
    theme = next;
    store.set("theme", next);
    document.querySelectorAll(`[${ATTR}]`).forEach((e) => e.setAttribute("data-ep-theme", next));
    paintToggleUi();
  }
  function setCollapsed(on) {
    if (on) blurField();
    collapsed = on;
    store.set("collapsed", on ? "1" : "0");
    paintToggleUi();
  }
  function injectStyles() {
    const s = document.createElement("style");
    s.setAttribute(ATTR, "style");
    const P = `[${ATTR}="panel"]`;
    const T = `[${ATTR}="toggle"]`;
    const FONT = `-apple-system, BlinkMacSystemFont, system-ui, Inter, "Segoe UI", Roboto, sans-serif`;
    const SOLID_DARK = `--ep-bg: #111111; --ep-toast: #111111; --ep-field: #2b2b2b; --ep-hover: #282828; --ep-chip: #2b2b2b;
      --ep-line: rgba(255, 255, 255, 0.08); --ep-line2: rgba(255, 255, 255, 0.12); --ep-edge: transparent; --ep-scroll: #3a3a3a;
      --ep-text: #ffffff; --ep-text2: #ffffff; --ep-muted: #999999; --ep-faint: #959595; --ep-disabled: #666666; --ep-comp: #0099ff;
      --ep-ok: #3ccf7f; --ep-warn: #ffcd29; --ep-err: #ff7262; --ep-seg: #4a4a4a; --ep-pop: #1c1c1c;
      --ep-seg-shadow: 0 1px 2px rgba(0, 0, 0, 0.4); --ep-active: #232323;
      --ep-shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 0 0 0.5px rgba(255, 255, 255, 0.06);`;
    const SOLID_LIGHT = `--ep-bg: #ffffff; --ep-toast: #ffffff; --ep-field: #f3f3f3; --ep-hover: #f3f3f3; --ep-chip: #f3f3f3;
      --ep-line: #eeeeee; --ep-line2: #e4e4e4; --ep-edge: transparent; --ep-scroll: #d0d0d0;
      --ep-text: #333333; --ep-text2: #333333; --ep-muted: #666666; --ep-faint: #686868; --ep-disabled: #bbbbbb; --ep-comp: #006acc;
      --ep-ok: #0b6b32; --ep-warn: #7a4900; --ep-err: #a82508; --ep-seg: #ffffff; --ep-pop: #ffffff;
      --ep-seg-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.06); --ep-active: #dddddd;
      --ep-shadow: 0 10px 30px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.08);`;
    const ACC = "#0b6fd6";
    const ACC_HOVER = "#095fb8";
    const TINT = "#0099ff";
    const chevron = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5'%3E%3Cpath d='M.5.5 4 4 7.5.5' fill='none' stroke='%23999999' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E")`;
    s.textContent = `
    [${ATTR}] { ${SOLID_DARK} }
    [${ATTR}][data-ep-theme="light"] { ${SOLID_LIGHT} }
    html.element-picking, html.element-picking * { cursor: crosshair !important; }
    html.element-editing, html.element-editing * { cursor: default !important; }
    html.ep-scrubbing, html.ep-scrubbing * { cursor: ew-resize !important; user-select: none !important; }
    [${ATTR}="box"] { position: fixed; display: none; z-index: 2147483000; pointer-events: none;
      outline: 2px solid #7c3aed; background: rgba(124, 58, 237, 0.08); border-radius: 2px; }
    html.element-editing [${ATTR}="box"] { outline: 1px solid #0d99ff; background: none; border-radius: 0; }
    [${ATTR}="tag"] { position: fixed; display: none; z-index: 2147483001; pointer-events: none; max-width: 90vw;
      padding: 2px 9px; border-radius: 4px; background: #7c3aed; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      font: 500 12px/20px ui-monospace, SFMono-Regular, Menlo, monospace; }
    html.element-editing [${ATTR}="tag"] { background: ${ACC}; padding: 1px 8px; border-radius: 3px; font: 500 11px/20px ${FONT}; }
    [${ATTR}="sel"] { position: fixed; display: none; z-index: 2147483000; pointer-events: none; outline: 1px solid #0d99ff; }
    [${ATTR}="sel"] i { position: absolute; width: 7px; height: 7px; box-sizing: border-box; background: #fff; border: 1px solid #0d99ff; }
    [${ATTR}="sel"] i:nth-child(1) { left: -4px; top: -4px; } [${ATTR}="sel"] i:nth-child(2) { right: -4px; top: -4px; }
    [${ATTR}="sel"] i:nth-child(3) { right: -4px; bottom: -4px; } [${ATTR}="sel"] i:nth-child(4) { left: -4px; bottom: -4px; }
    [${ATTR}="sel2"] { position: fixed; display: none; z-index: 2147483000; pointer-events: none; outline: 1px solid #0d99ff; }
    [${ATTR}="flash"] { position: fixed; z-index: 2147482999; pointer-events: none; outline: 1px solid #0d99ff; background: rgba(13,153,255,0.10);
      opacity: 0; transition: opacity 0.25s; }
    [${ATTR}="flash"].on { opacity: 1; animation: ep-flash 1.1s ease-out forwards; }
    @keyframes ep-flash { 0%, 55% { opacity: 1; } 100% { opacity: 0; } }
    [${ATTR}="size"] { position: fixed; display: none; z-index: 2147483001; pointer-events: none; padding: 0 5px; border-radius: 3px;
      background: ${ACC}; color: #fff; font: 500 11px/20px ${FONT}; white-space: nowrap; font-variant-numeric: tabular-nums; }

    ${T} { position: fixed; left: 12px; bottom: 12px; z-index: 2147483002; display: flex; gap: 2px; padding: 3px; border-radius: 10px;
      background: var(--ep-bg); box-shadow: 0 0 0 0.5px rgba(0,0,0,0.5), 0 4px 14px rgba(0,0,0,0.25); font: 500 12px/1 ${FONT}; }
    ${T} button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 10px 0 8px;
      border-radius: 7px; color: var(--ep-text2); cursor: pointer !important; font: inherit; transition: background 0.12s, color 0.12s; }
    ${T} button * { cursor: pointer !important; }
    ${T} button:hover { background: var(--ep-hover); color: var(--ep-text); }
    ${T} button.on[data-mode="pick"] { background: #7c3aed; color: #fff; }
    ${T} button.on[data-mode="edit"] { background: ${ACC}; color: #fff; }
    ${T} button.on[data-mode="components"] { background: ${ACC}; color: #fff; }
    [${ATTR}="fab"][data-mode="components"] { background: ${ACC}; color: #fff; }
    ${T} svg { width: 14px; height: 14px; }
    ${T} .ep-sep { width: 1px; margin: 5px 3px; background: var(--ep-line); }
    ${T} button.ep-ico { padding: 0 7px; color: var(--ep-muted); }
    ${T} button.ep-ico:hover { color: var(--ep-text); }
    ${T} button.ep-ico.on { color: #0d99ff; }

    [${ATTR}="toast"] { position: fixed; left: 50%; bottom: 20px; z-index: 2147483003; transform: translate(-50%, 8px); opacity: 0;
      padding: 8px 14px; border-radius: 8px; background: var(--ep-toast); color: var(--ep-text); font: 13px/18px system-ui, sans-serif;
      pointer-events: none; transition: opacity 0.2s, transform 0.2s; }
    [${ATTR}="toast"].on { opacity: 1; transform: translate(-50%, 0); }

    ${P} { position: fixed; top: 8px; right: 8px; z-index: 2147483002; display: none; width: 312px; max-height: calc(100vh - 16px);
      overflow: hidden auto; box-sizing: border-box; background: var(--ep-bg); color: var(--ep-text); border-radius: 12px;
      box-shadow: 0 0 0 0.5px rgba(0,0,0,0.6), 0 0 0 1px var(--ep-edge) inset, 0 12px 32px rgba(0,0,0,0.35), 0 2px 6px rgba(0,0,0,0.2);
      font: 500 12px/1.5 ${FONT}; letter-spacing: normal; text-align: left; color-scheme: dark; -webkit-font-smoothing: antialiased;
      scrollbar-width: thin; scrollbar-color: var(--ep-scroll) transparent; cursor: default; }
    ${P}.on { display: block; }
    ${P}.ep-wide { width: 380px; }
    ${P}.ep-moving { transition: none !important; }
    ${P} header { cursor: grab; }
    ${P}.ep-moving header { cursor: grabbing; }
    html.ep-collapsed [${ATTR}="toggle"], html.ep-collapsed [${ATTR}="panel"], html.ep-collapsed [${ATTR}="toast"], html.ep-collapsed [${ATTR}="intro"] { display: none !important; }
    [${ATTR}="fab"] { all: unset; position: fixed; left: 12px; bottom: 12px; z-index: 2147483002; display: none; place-items: center; width: 36px; height: 36px;
      border-radius: 50%; background: var(--ep-bg); color: var(--ep-text2); cursor: pointer !important;
      box-shadow: 0 0 0 0.5px rgba(0,0,0,0.5), 0 4px 14px rgba(0,0,0,0.25); }
    [${ATTR}="fab"][data-mode="edit"] { background: ${ACC}; color: #fff; }
    [${ATTR}="fab"][data-mode="pick"] { background: #7c3aed; color: #fff; }
    [${ATTR}="fab"] svg { width: 16px; height: 16px; pointer-events: none; }
    html.ep-collapsed [${ATTR}="fab"] { display: grid; }
    [${ATTR}="drop"] { position: fixed; display: none; z-index: 2147483001; pointer-events: none; background: #0d99ff; border-radius: 1px;
      box-shadow: 0 0 0 1px #fff; }
    [${ATTR}="dropbox"] { position: fixed; display: none; z-index: 2147483000; pointer-events: none; outline: 2px solid #0d99ff; background: rgba(13,153,255,0.06); }
    html.ep-dragging, html.ep-dragging * { cursor: grabbing !important; user-select: none !important; }
    ${P} .ep-hint { margin-top: 8px; color: var(--ep-text2); line-height: 17px; }
    ${P} .ep-hint span { color: var(--ep-muted); font-size: 12px; }
    ${P}[data-ep-theme="light"], ${T}[data-ep-theme="light"], [${ATTR}="toast"][data-ep-theme="light"] {
      box-shadow: 0 0 0 0.5px rgba(0,0,0,0.14), 0 10px 28px rgba(0,0,0,0.14), 0 2px 6px rgba(0,0,0,0.08); }
    ${P} .ep-btn.ep-pri { color: #fff; }
    ${P} * { box-sizing: border-box; margin: 0; letter-spacing: inherit; text-transform: none; font-family: inherit; }
    ${P} svg { display: block; width: 12px; height: 12px; flex: none; }
    ${P} :is(button, input, select) { all: unset; box-sizing: border-box; font: inherit; }
    ${P} button { cursor: default !important; }
    ${P} button * { cursor: default !important; }

    ${P} header { padding: 10px 8px 10px 12px; border-bottom: 1px solid var(--ep-line); }
    ${P} .ep-title { display: flex; align-items: center; gap: 6px; height: 24px; }
    ${P} .ep-title > svg { width: 14px; height: 14px; color: var(--ep-muted); margin: 0 1px 0 2px; }
    ${P} .ep-title.ep-inst > svg, ${P} .ep-title.ep-inst b { color: var(--ep-comp); }
    ${P} .ep-cf input[data-k="hex"][data-tok] { text-transform: none; color: var(--ep-comp); }
    ${P} .ep-off { flex: none; width: 6px; height: 6px; margin: 0 4px 0 2px; border-radius: 50%; background: var(--ep-warn); }
    ${P} .ep-lb { all: unset; flex: none; display: grid; place-items: center; width: 18px; height: 20px; margin-right: 2px; border-radius: 4px;
      color: var(--ep-faint); opacity: 0; transition: opacity 0.1s; }
    ${P} .ep-f:hover .ep-lb, ${P} .ep-lb:focus-visible { opacity: 1; }
    ${P} .ep-lb:hover { color: var(--ep-text); background: var(--ep-line); }
    ${P} .ep-lb svg { width: 11px; height: 11px; }
    ${P} .ep-libcomp { display: flex; align-items: center; gap: 6px; margin-top: 6px; padding: 3px 6px; border-radius: 5px; background: var(--ep-field); font-size: 11px; }
    ${P} .ep-libcomp svg { width: 12px; height: 12px; flex: none; color: var(--ep-comp); }
    ${P} .ep-libcomp span { color: var(--ep-text); font-weight: 600; }
    ${P} .ep-browse { gap: 5px; height: 24px; padding: 0 8px; font-weight: 500; }
    ${P} .ep-browse svg { width: 12px; height: 12px; color: var(--ep-comp); }
    ${P} .ep-comps .ep-sh > span { font-weight: 600; }
    ${P} .ep-target { display: flex; align-items: center; gap: 6px; margin-top: 8px; padding: 6px 8px; border-radius: 10px; background: var(--ep-field); color: var(--ep-text2); }
    ${P} .ep-target svg { width: 12px; height: 12px; color: #0d99ff; }
    ${P} .ep-target span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    ${P} .ep-target.ep-none span { white-space: normal; color: var(--ep-muted); }
    ${P} .ep-lnk { color: #0d99ff !important; cursor: pointer !important; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }
    ${P} .ep-bsearch { display: flex; gap: 6px; margin: 2px 0 8px; }
    ${P} .ep-bsearch .ep-csearch { flex: 1; margin: 0; }
    ${P} .ep-clib { width: 120px; }
    ${P} .ep-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    ${P} .ep-card { display: flex !important; flex-direction: column; gap: 3px; padding: 6px; border-radius: 12px; background: var(--ep-field);
      cursor: grab !important; text-align: left; min-width: 0; transition: background 0.12s, box-shadow 0.12s; }
    ${P} .ep-card:hover { box-shadow: inset 0 0 0 1px var(--ep-comp); }
    ${P} .ep-card * { cursor: grab !important; }
    ${P} .ep-cthumb { display: grid; place-items: center; height: 76px; border-radius: 8px; background: rgba(127,127,127,0.12); overflow: hidden; color: var(--ep-comp); }
    ${P} .ep-cthumb img, ${P} .ep-big img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; pointer-events: none; }
    ${P} .ep-cthumb svg { width: 18px; height: 18px; }
    ${P} .ep-card > b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 2px; }
    ${P} .ep-cmeta { display: flex; gap: 6px; padding: 0 2px; font-size: 11px; color: var(--ep-muted); }
    ${P} .ep-cmeta em { font-style: normal; padding: 0 5px; border-radius: 6px; background: rgba(13,153,255,0.14); color: var(--ep-comp); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    ${P} .ep-cmeta i { font-style: normal; white-space: nowrap; }
    ${P} .ep-cmeta i.ep-via { color: #d97757; }
    [${ATTR}]:not([data-ep-theme="light"]) .ep-cmeta em { color: #8fd0ff; background: rgba(13, 153, 255, 0.24); }
    [${ATTR}]:not([data-ep-theme="light"]) :is(.ep-cmeta i.ep-via, .ep-badge) { color: #f2a68c; }
    ${P} .ep-claude { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
    ${P} .ep-claude .ep-btn { gap: 6px; height: 26px; padding: 0 10px; }
    ${P} .ep-claude .ep-btn svg { color: #d97757; }
    ${P} .ep-badge { flex: none; padding: 0 7px; border-radius: 6px; background: rgba(217, 119, 87, 0.16); color: #d97757; font: 600 11px/18px ${FONT}; font-style: normal; white-space: nowrap; }
    ${P} .ep-note.ep-wrap { white-space: normal; }
    ${P} .ep-detail { display: flex; flex-direction: column; gap: 8px; }
    ${P} .ep-backb svg { width: 12px; height: 12px; }
    ${P} .ep-big { height: 150px !important; display: grid !important; place-items: center; padding: 10px; }
    ${P} .ep-big svg { width: 28px; height: 28px; color: var(--ep-comp); }
    ${P} .ep-dname { display: flex; align-items: baseline; gap: 8px; }
    ${P} .ep-dname b { font-size: 13px; font-weight: 600; }
    ${P} .ep-dname em { font-style: normal; color: var(--ep-muted); }
    ${P} .ep-vchips { display: flex; flex-wrap: wrap; gap: 4px; }
    ${P} .ep-vchip { height: 22px; padding: 0 9px; border-radius: 11px; background: var(--ep-field); color: var(--ep-text2); cursor: pointer !important; }
    ${P} .ep-vchip.on { background: ${ACC}; color: #fff; }
    ${P} .ep-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    ${P} .ep-actions .ep-btn { justify-content: flex-start; gap: 6px; height: 30px; padding: 0 10px; border-radius: 10px; }
    ${P} .ep-actions .ep-btn svg { color: var(--ep-comp); }
    ${P} .ep-actions .ep-btn.on { box-shadow: inset 0 0 0 1px var(--ep-comp); }
    [${ATTR}="ghost"] { position: fixed; display: none; z-index: 2147483004; pointer-events: none; align-items: center; gap: 8px; padding: 6px 10px 6px 6px;
      border-radius: 12px; background: var(--ep-bg); color: var(--ep-text); font: 600 12px/16px ${FONT};
      box-shadow: 0 0 0 1px var(--ep-edge), 0 10px 30px rgba(0,0,0,0.3); }
    [${ATTR}="ghost"].on { display: flex; }
    [${ATTR}="ghost"] img, [${ATTR}="ghost"] svg { width: 40px; height: 28px; object-fit: contain; border-radius: 6px; }
    [${ATTR}="intro"] { position: fixed; left: 12px; bottom: 60px; z-index: 2147483003; display: none; width: 320px; box-sizing: border-box;
      padding: 14px 16px; border-radius: 18px; background: var(--ep-bg); color: var(--ep-text); font: 400 12px/18px ${FONT};
      box-shadow: 0 0 0 1px var(--ep-edge), 0 14px 40px rgba(0,0,0,0.3); }
    [${ATTR}="intro"].on { display: block; }
    [${ATTR}="intro"] > b { display: block; margin-bottom: 8px; font-size: 13px; font-weight: 600; }
    [${ATTR}="intro"] ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
    [${ATTR}="intro"] li { display: flex; gap: 8px; align-items: baseline; }
    [${ATTR}="intro"] li span { color: var(--ep-text2); }
    [${ATTR}="intro"] .ep-k { flex: none; display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px 1px 5px; border-radius: 8px; color: #fff; font: 600 11px/18px ${FONT}; font-style: normal; }
    [${ATTR}="intro"] .ep-k svg { width: 11px; height: 11px; }
    [${ATTR}="intro"] .ep-kp { background: #7c3aed; } [${ATTR}="intro"] .ep-ke { background: ${ACC}; } [${ATTR}="intro"] .ep-kc { background: ${ACC}; }
    [${ATTR}="intro"] .ep-more { margin-top: 8px; color: var(--ep-muted); font-size: 11px; }
    [${ATTR}="intro"] .ep-keys { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--ep-line); font-size: 11px; }
    [${ATTR}="intro"] kbd { font: 500 11px/18px ui-monospace, SFMono-Regular, Menlo, monospace; padding: 0 5px; border-radius: 5px; background: var(--ep-field); color: var(--ep-text); white-space: nowrap; }
    [${ATTR}="intro"] .ep-keys span { color: var(--ep-text2); }
    [${ATTR}="intro"] button { all: unset; display: inline-block; margin-top: 12px; padding: 5px 14px; border-radius: 10px; background: ${ACC}; color: #fff; font-weight: 600; cursor: pointer !important; }
    ${P} .ep-libcomp.ep-linked { box-shadow: inset 0 0 0 1px var(--ep-comp); }
    ${P} .ep-csearch { margin-bottom: 6px; }
    ${P} .ep-clist { display: flex; flex-direction: column; gap: 2px; max-height: 340px; overflow: auto; margin-right: -4px; padding-right: 4px; }
    ${P} .ep-cgh { margin: 8px 0 4px; color: var(--ep-muted); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
    ${P} .ep-comp { display: flex; align-items: center; gap: 8px; padding: 4px; border-radius: 6px; }
    ${P} .ep-comp:hover { background: var(--ep-hover); }
    ${P} .ep-comp.on { box-shadow: inset 0 0 0 1px var(--ep-comp); }
    ${P} .ep-thumb { flex: none; display: grid; place-items: center; width: 44px; height: 32px; border-radius: 4px; background: var(--ep-field); color: var(--ep-comp); overflow: hidden; }
    ${P} .ep-thumb img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; }
    ${P} .ep-thumb svg { width: 14px; height: 14px; }
    ${P} .ep-cbtns { flex: none; display: flex; gap: 0; }
    ${P} .ep-cbtns .ep-ib.on { color: var(--ep-comp); }
    ${P} .ep-cv { margin-top: 3px; height: 22px; }
    ${P} .ep-cv select { font-size: 11px; }
    ${P} .ep-libcomp em { margin-left: auto; color: var(--ep-muted); font-style: normal; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    ${P} .ep-fold { all: unset; display: flex; align-items: center; gap: 4px; margin-left: -4px; cursor: pointer !important; font-weight: 600; color: var(--ep-text); }
    ${P} .ep-libs.ep-empty .ep-fold { color: var(--ep-muted); font-weight: 500; }
    ${P} .ep-fold svg { width: 12px; height: 12px; color: var(--ep-muted); transition: transform 0.12s; }
    ${P} .ep-fold.on svg { transform: rotate(90deg); }
    ${P} .ep-count { margin-left: 2px; padding: 0 6px; border-radius: 8px; background: var(--ep-field); color: var(--ep-muted); font: 500 11px/18px ${FONT}; font-style: normal; }
    ${P} .ep-libadd { display: flex; gap: 6px; align-items: center; margin-bottom: 6px; }
    ${P} .ep-libadd .ep-f { flex: 1; }
    ${P} .ep-libadd .ep-btn { gap: 6px; }
    ${P} .ep-btn[disabled] { opacity: 0.6; }
    ${P} .ep-spin { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid currentColor; border-right-color: transparent; animation: ep-spin 0.7s linear infinite; }
    @keyframes ep-spin { to { transform: rotate(360deg); } }
    ${P} .ep-liberr { margin: 0 0 6px; color: var(--ep-err); font-size: 12px; line-height: 1.45; }
    ${P} .ep-wrap { white-space: normal; line-height: 1.45; font-size: 12px; margin-bottom: 6px; }
    ${P} .ep-liblist { display: flex; flex-direction: column; gap: 2px; }
    ${P} .ep-lib { display: flex; align-items: center; gap: 8px; padding: 4px 0 4px 2px; border-radius: 5px; }
    ${P} .ep-libic { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 5px; background: var(--ep-field); color: var(--ep-muted); }
    ${P} .ep-libic svg { width: 12px; height: 12px; }
    ${P} .ep-libt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
    ${P} .ep-libt b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    ${P} .ep-libt span { color: var(--ep-muted); font-size: 11px; line-height: 1.45; }
    ${P} .ep-libt .ep-libnote { color: var(--ep-warn); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    ${P} .ep-pop { position: absolute; left: 8px; right: 8px; z-index: 2; max-height: 260px; overflow: auto; padding: 6px; border-radius: 8px; background: var(--ep-pop);
      box-shadow: 0 0 0 0.5px rgba(0,0,0,0.4), 0 8px 24px rgba(0,0,0,0.3); }
    ${P} .ep-pg + .ep-pg { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--ep-line); }
    ${P} .ep-pgh { padding: 4px 4px 5px; color: var(--ep-muted); font-size: 11px; font-weight: 600; }
    ${P} .ep-swr { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; height: 24px; padding: 0 6px; border-radius: 4px; cursor: pointer !important; }
    ${P} .ep-swr:hover { background: var(--ep-hover); }
    ${P} .ep-swr.on { box-shadow: inset 0 0 0 1px #0d99ff; }
    ${P} .ep-swr i { flex: none; width: 14px; height: 14px; border-radius: 3px; background: var(--c); box-shadow: inset 0 0 0 1px rgba(127,127,127,0.35); }
    ${P} .ep-swr span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ep-text); }
    ${P} .ep-swr em { color: var(--ep-faint); font-style: normal; font-size: 11px; }
    ${P} .ep-chips { display: flex; flex-wrap: wrap; gap: 4px; }
    ${P} .ep-sp { all: unset; display: inline-flex; align-items: baseline; gap: 5px; height: 22px; padding: 0 7px; border-radius: 4px; background: var(--ep-field); cursor: pointer !important; }
    ${P} .ep-sp:hover { box-shadow: inset 0 0 0 1px #0d99ff; }
    ${P} .ep-sp b { color: var(--ep-text); font-weight: 600; line-height: 22px; }
    ${P} .ep-sp span { color: var(--ep-faint); font-size: 11px; }
    ${P} .ep-ts select { padding-left: 2px; }
    ${P} .ep-ctx { display: flex; align-items: center; gap: 6px; margin: 6px 0 0; color: var(--ep-comp); font-size: 11px; }
    ${P} .ep-ctx svg { width: 12px; height: 12px; flex: none; }
    ${P} .ep-title b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    ${P} .ep-meta { display: flex; align-items: center; gap: 6px; min-height: 22px; padding: 0 0 0 23px; }
    ${P} .ep-sub { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ep-muted);
      font: 11px/18px ui-monospace, SFMono-Regular, Menlo, monospace; }
    ${P} .ep-chip { flex: none; max-width: 136px; height: 20px; padding: 0 7px; border-radius: 4px; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; background: var(--ep-field); color: var(--ep-muted); font-size: 11px; line-height: 20px; font-weight: 500; transition: background 0.2s, color 0.2s; }
    ${P} .ep-chip[hidden] { display: none; }
    ${P} .ep-chip[data-s="live"] { color: var(--ep-muted); }
    ${P} .ep-chip[data-s="live"]::before { content: ''; display: inline-block; width: 5px; height: 5px; margin: 0 5px 1px 0; border-radius: 50%; background: #14ae5c; }
    ${P} .ep-chip[data-s="saving"] { color: var(--ep-text); }
    ${P} .ep-chip[data-s="saved"] { background: rgba(20,174,92,0.18); color: var(--ep-ok); }
    ${P} .ep-chip[data-s="preview"] { background: rgba(255,199,0,0.13); color: var(--ep-warn); }
    ${P} .ep-chip[data-s="error"] { background: rgba(242,72,34,0.16); color: var(--ep-err); }

    ${P} .ep-sec { padding: 6px 8px 10px 12px; border-bottom: 1px solid var(--ep-line); }
    ${P} .ep-sec.ep-empty { padding-bottom: 6px; }
    ${P} .ep-sh { display: flex; align-items: center; justify-content: space-between; height: 32px; font-weight: 600; }
    ${P} .ep-sec.ep-empty .ep-sh span { color: var(--ep-muted); font-weight: 500; }
    ${P} .ep-row { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr) 24px; gap: 4px 8px; align-items: center; margin-bottom: 4px; }
    ${P} .ep-row:last-child { margin-bottom: 0; }
    ${P} .ep-span2 { grid-column: span 2; }

    ${P} .ep-f { position: relative; display: flex; align-items: center; height: 24px; min-width: 0; border-radius: 5px; background: var(--ep-field);
      box-shadow: inset 0 0 0 1px transparent; transition: box-shadow 0.1s; }
    ${P} .ep-f:hover { box-shadow: inset 0 0 0 1px var(--ep-line2); }
    ${P} .ep-f:focus-within { box-shadow: inset 0 0 0 1px #0d99ff; }
    ${P} .ep-f:has(input.bad) { box-shadow: inset 0 0 0 1px #f24822; }
    ${P} .ep-ic { flex: none; display: grid; place-items: center; width: 24px; height: 24px; color: var(--ep-muted); }
    ${P} [data-scrub], ${P} [data-scrub] * { cursor: ew-resize !important; user-select: none; }
    ${P} .ep-f:hover .ep-ic { color: var(--ep-text2); }
    ${P} .ep-t { font: 500 11px/1 ${FONT}; }
    ${P} .ep-ic:has(.ep-t) { width: 20px; padding-left: 2px; }
    ${P} .ep-ic:empty { width: 8px; }
    ${P} .ep-f input { flex: 1; min-width: 0; height: 24px; padding: 0 6px 0 0; color: var(--ep-text); font-variant-numeric: tabular-nums;
      white-space: nowrap; overflow: hidden; cursor: text !important; }
    ${P} .ep-f input::placeholder { color: var(--ep-faint); }
    ${P} .ep-f input::selection { background: rgba(13,153,255,0.55); }
    ${P} .ep-f input.bad { color: var(--ep-err); }
    ${P} .ep-f em { flex: none; padding: 0; color: var(--ep-faint); font-style: normal; font-size: 11px; }
    ${P} select.ep-mode { flex: none; width: 16px; height: 24px; line-height: 24px; border-radius: 0 5px 5px 0; color: transparent; text-indent: 40px; overflow: hidden;
      background: ${chevron} no-repeat center; cursor: default !important; }
    ${P} select.ep-mode:hover, ${P} select.ep-mode:focus { background-color: var(--ep-line); }
    ${P} select option { color: var(--ep-text); background: var(--ep-bg); }
    ${P} .ep-dd select { flex: 1; min-width: 0; height: 24px; line-height: 24px; padding: 0 22px 0 8px; color: var(--ep-text); white-space: nowrap; overflow: hidden;
      text-overflow: ellipsis; background: ${chevron} no-repeat right 8px center; cursor: default !important; }
    ${P} .ep-ro .ep-val { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ep-text); }
    ${P} .ep-ro:hover { box-shadow: none; }

    ${P} .ep-cf .ep-sw { position: relative; flex: none; display: grid; place-items: center; width: 24px; height: 24px; }
    ${P} .ep-sw i { width: 14px; height: 14px; border-radius: 3px; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.14);
      background: linear-gradient(var(--c), var(--c)), repeating-conic-gradient(#d9d9d9 0 25%, #fff 0 50%) 0 0 / 6px 6px; }
    ${P} .ep-sw input[type="color"] { position: absolute; inset: 5px; width: 14px; height: 14px; opacity: 0; cursor: default !important; }
    ${P} .ep-cf input[data-k="hex"] { text-transform: uppercase; }

    ${P} .ep-ib { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 5px; color: var(--ep-muted); transition: background 0.1s, color 0.1s; }
    ${P} .ep-ib:hover { background: var(--ep-hover); color: var(--ep-text); }
    ${P} .ep-ib.on { background: var(--ep-field); color: #0d99ff; }
    ${P} header .ep-ib { width: 24px; height: 24px; }

    ${P} .ep-seg { display: flex; height: 24px; padding: 1px; border-radius: 5px; background: var(--ep-field); }
    ${P} .ep-seg button { flex: 1; display: grid; place-items: center; min-width: 0; border-radius: 4px; color: var(--ep-muted); transition: background 0.1s, color 0.1s; }
    ${P} .ep-seg button:hover { color: var(--ep-text); }
    ${P} .ep-seg button.on { background: var(--ep-seg); color: var(--ep-text); box-shadow: 0 0 0 0.5px rgba(0,0,0,0.3); }
    ${P} .ep-note { color: var(--ep-muted); padding: 0 2px; white-space: nowrap; }
    ${P} .ep-sec > .ep-note { margin-top: 2px; }

    ${P} .ep-alrow { align-items: stretch; }
    ${P} .ep-al { display: grid; grid-template: repeat(3, 1fr) / repeat(3, 1fr); height: 52px; padding: 3px; border-radius: 5px; background: var(--ep-field); }
    ${P} .ep-dot { display: flex; align-items: center; justify-content: center; gap: 1.5px; border-radius: 3px; }
    ${P} .ep-dot i { display: none; flex: none; border-radius: 1px; background: #0d99ff; }
    ${P} .ep-dot::before { content: ''; width: 2px; height: 2px; border-radius: 1px; background: var(--ep-faint); }
    ${P} .ep-dot:hover::before { background: var(--ep-text2); width: 3px; height: 3px; }
    ${P} .ep-dot.on::before { display: none; }
    ${P} .ep-dot.on i { display: block; }
    ${P} .ep-al[data-dir="row"] .ep-dot i { width: 3px; }
    ${P} .ep-al[data-dir="row"] .ep-dot i:nth-child(1) { height: 7px; } ${P} .ep-al[data-dir="row"] .ep-dot i:nth-child(2) { height: 11px; }
    ${P} .ep-al[data-dir="row"] .ep-dot i:nth-child(3) { height: 5px; }
    ${P} .ep-al[data-dir="col"] .ep-dot { flex-direction: column; }
    ${P} .ep-al[data-dir="col"] .ep-dot i { height: 2.5px; }
    ${P} .ep-al[data-dir="col"] .ep-dot i:nth-child(1) { width: 8px; } ${P} .ep-al[data-dir="col"] .ep-dot i:nth-child(2) { width: 12px; }
    ${P} .ep-al[data-dir="col"] .ep-dot i:nth-child(3) { width: 6px; }
    ${P} .ep-al[data-y="0"][data-dir="row"] .ep-dot { align-items: flex-start; } ${P} .ep-al[data-y="2"][data-dir="row"] .ep-dot { align-items: flex-end; }
    ${P} .ep-al[data-x="0"][data-dir="col"] .ep-dot { align-items: flex-start; } ${P} .ep-al[data-x="2"][data-dir="col"] .ep-dot { align-items: flex-end; }
    ${P} .ep-al[data-dir="row"] .ep-dot { padding: 3px 0; } ${P} .ep-al[data-dir="col"] .ep-dot { padding: 0 4px; }
    ${P} .ep-stack { grid-column: span 2; display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    ${P} .ep-stack .ep-f { width: calc(100% - 32px); }
    ${P} .ep-tg { display: flex; align-items: center; gap: 5px; height: 24px; padding: 0 6px; border-radius: 5px; color: var(--ep-muted); white-space: nowrap;
      overflow: hidden; transition: background 0.1s, color 0.1s; }
    ${P} .ep-tg span { overflow: hidden; text-overflow: ellipsis; }
    ${P} .ep-tg:hover { background: var(--ep-hover); color: var(--ep-text); }
    ${P} .ep-scope { margin: 8px 0 0; height: 26px; }
    ${P} .ep-scope button { display: flex; align-items: center; justify-content: center; gap: 5px; font-weight: 500; white-space: nowrap; }
    ${P} .ep-scope button svg { width: 11px; height: 11px; }
    ${P} .ep-scope button.on svg { color: var(--ep-comp); }
    ${P} .ep-title > svg[viewBox="0 0 16 16"] { flex: none; }
    ${P} .ep-wide { display: flex; align-items: center; gap: 6px; width: 100%; height: 28px; padding: 0 8px; border-radius: 5px; background: var(--ep-field);
      color: var(--ep-text); font-weight: 500; transition: background 0.1s; }
    ${P} .ep-wide:hover { background: var(--ep-line); }
    ${P} .ep-wide span { flex: 1; }
    ${P} .ep-wide kbd { font: 500 11px/18px ${FONT}; color: var(--ep-faint); padding: 0 4px; border-radius: 3px; background: var(--ep-bg); }
    ${P} .ep-tg.on { background: var(--ep-field); color: var(--ep-text); box-shadow: inset 0 0 0 1px #0d99ff; }

    ${P} footer { padding: 10px 8px 12px 12px; }
    ${P} .ep-status:empty { display: none; }
    ${P} .ep-status { min-height: 18px; margin: 0 0 8px; color: var(--ep-muted); font-size: 12px; line-height: 1.45; }
    ${P} .ep-status[data-s="saved"] { color: var(--ep-ok); }
    ${P} .ep-status[data-s="preview"] { color: var(--ep-warn); }
    ${P} .ep-status[data-s="error"] { color: var(--ep-err); }
    ${P} .ep-btns { display: flex; gap: 8px; }
    ${P} .ep-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 10px; border-radius: 5px;
      font-weight: 500; color: var(--ep-text); box-shadow: inset 0 0 0 1px var(--ep-line2); transition: background 0.1s; }
    ${P} .ep-btn:hover { background: var(--ep-hover); }
    ${P} .ep-btn.ep-pri { flex: 1; background: ${ACC}; box-shadow: none; }
    ${P} .ep-btn.ep-pri:hover { background: ${ACC_HOVER}; }
  
    /* Framer look. No strokes: separation comes from filled wells, whitespace and faint full-width dividers. */
    ${P}, ${T}, [${ATTR}="toast"], [${ATTR}="fab"], [${ATTR}="intro"], [${ATTR}="ghost"] { border: none; box-shadow: var(--ep-shadow); -webkit-backdrop-filter: none; backdrop-filter: none; background-image: none; text-shadow: none; }
    ${P}[data-ep-theme="light"], ${T}[data-ep-theme="light"], [${ATTR}="toast"][data-ep-theme="light"] { box-shadow: var(--ep-shadow); }
    ${P}, ${T}, [${ATTR}="toast"], [${ATTR}="intro"], [${ATTR}="ghost"], [${ATTR}="fab"] {
      font-family: ${FONT}; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; font-synthesis: none; letter-spacing: normal; }
    ${P} { border-radius: 12px; font-size: 12px; font-weight: 500; line-height: 1.5; }
    ${P}[data-ep-theme="light"] { color-scheme: light; }
    ${P} header { padding: 12px 10px 12px 16px; border-bottom: 1px solid var(--ep-line); }
    ${P} .ep-sec { padding: 8px 10px 14px 16px; border-bottom: 1px solid var(--ep-line); }
    ${P} .ep-sh { height: 34px; font-size: 12px; font-weight: 600; color: var(--ep-text); }
    ${P} .ep-row { gap: 6px 8px; margin-bottom: 6px; grid-template-columns: minmax(0,1fr) minmax(0,1fr) 30px; }
    /* Type scale: nothing below 11px anywhere. Body and prose 12px, small labels and chips 11px, headers 12px/600. */
    ${P} :is(.ep-sub, .ep-chip, .ep-count, .ep-ic, .ep-f em, .ep-cmeta, .ep-cgh, .ep-pgh, .ep-swr em, .ep-sp span,
      .ep-libt span, .ep-badge, .ep-t, .ep-cv select, .ep-vchip, .ep-libcomp, .ep-k) { font-size: 11px; font-weight: 500; }
    ${P} :is(.ep-note, .ep-hint, .ep-hint span, .ep-status, .ep-wrap, .ep-liberr, .ep-target, .ep-sh span) { font-size: 12px; font-weight: 500; }
    ${P} :is(.ep-note, .ep-hint, .ep-status, .ep-wrap, .ep-liberr, .ep-libt span, .ep-cmeta) { line-height: 1.45; }
    [${ATTR}="intro"] :is(.ep-keys, .ep-more, kbd, span, li) { font-size: 12px; line-height: 1.45; }
    [${ATTR}="intro"] kbd { font-size: 11px; line-height: 18px; }
    [${ATTR}="intro"] .ep-k { font-size: 11px; }
    /* Wells: 30px, 8px radius, borderless; focus = 1px inset tint. */
    ${P} :is(.ep-f, .ep-seg, .ep-al, .ep-wide, .ep-target, .ep-sp) { background: var(--ep-field); box-shadow: none; border: none; border-radius: 8px; }
    ${P} .ep-f { height: 30px; padding-left: 10px; }
    ${P} .ep-f input, ${P} .ep-dd select { height: 30px; line-height: 30px; font-weight: 500; font-size: 12px; }
    ${P} .ep-dd select { padding: 0 20px 0 0; background-position: calc(100% - 8px) center; }
    ${P} .ep-f:hover { box-shadow: none; background: var(--ep-hover); }
    ${P} .ep-f:focus-within, ${P} .ep-f.on { box-shadow: inset 0 0 0 1px ${TINT}; }
    ${P} :is(button, input, select):focus-visible, ${T} button:focus-visible, [${ATTR}="intro"] button:focus-visible { outline: none; box-shadow: inset 0 0 0 1px ${TINT}; }
    ${P} .ep-ib { width: 30px; height: 30px; border-radius: 8px; }
    ${P} header .ep-ib { width: 26px; height: 26px; }
    /* Segmented controls: a filled well, the active segment a raised lighter pill. */
    ${P} .ep-seg { height: 30px; padding: 2px; gap: 2px; }
    ${P} .ep-seg button { border-radius: 6px; font-weight: 500; }
    ${P} .ep-seg button.on { background: var(--ep-seg); color: var(--ep-text); box-shadow: var(--ep-seg-shadow); }
    ${P} .ep-al { height: 60px; padding: 4px; }
    ${P} .ep-tg { height: 30px; border-radius: 8px; }
    ${P} .ep-tg.on { background: var(--ep-seg); box-shadow: var(--ep-seg-shadow); }
    /* Buttons: 600 weight, well background, hover = secondary, primary = tint. */
    ${P} .ep-btn { height: 30px; padding: 0 12px; border-radius: 8px; font-weight: 600; background: var(--ep-field); box-shadow: none; transition: background-color 0.2s; }
    ${P} .ep-btn:hover, ${P} .ep-btn:focus-visible { background: var(--ep-hover); }
    ${P} .ep-btn:active { background: var(--ep-active); }
    ${P} .ep-btn.ep-pri { background: ${ACC}; color: #fff; }
    ${P} .ep-btn.ep-pri:hover { background: ${ACC_HOVER}; }
    ${P} [disabled], ${P} .ep-dis { color: var(--ep-disabled); }
    ${P} :is(.ep-chip, .ep-count, .ep-badge, .ep-cmeta em, .ep-vchip, .ep-libcomp, .ep-libic) { border-radius: 6px; background: var(--ep-chip); }
    ${P} .ep-pop { border: none; border-radius: 10px; box-shadow: var(--ep-shadow); }
    /* Widget: the same recipe \u2014 dark pill, 30px segments, the active mode a tint pill. */
    ${T} { border-radius: 12px; padding: 4px; gap: 2px; font-size: 12px; font-weight: 500; }
    ${T} button { height: 30px; border-radius: 8px; padding: 0 10px 0 8px; }
    ${T} button.on[data-mode] { font-weight: 600; }
    ${T} .ep-sep { margin: 6px 3px; }
    [${ATTR}="fab"] { border-radius: 12px; box-sizing: border-box; }
    [${ATTR}="toast"] { border-radius: 10px; padding: 8px 14px; font-size: 12px; font-weight: 500; line-height: 1.5; }
    [${ATTR}="intro"] { border-radius: 12px; font-size: 12px; font-weight: 500; line-height: 1.5; }
    [${ATTR}="intro"] b { font-weight: 600; }
    [${ATTR}="intro"] kbd { border-radius: 6px; background: var(--ep-chip); }
    [${ATTR}="intro"] button { height: 30px; padding: 0 14px; border-radius: 8px; font-weight: 600; line-height: 30px; }
    [${ATTR}="ghost"] { border-radius: 10px; }
    /* Tags and size chips on the page: tint chips (the darker tint, so white text stays readable). */
    [${ATTR}="tag"], [${ATTR}="size"] { border: none; border-radius: 6px; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18); font-weight: 600; }
    html.element-editing [${ATTR}="tag"] { background: ${ACC}; border-radius: 6px; }
`;
    document.head.append(s);
  }
  var noMulti = false;
  var replaying = false;
  var withoutSpread = (fn) => {
    noMulti = true;
    try {
      fn();
    } finally {
      noMulti = false;
    }
  };
  function spread(node, prop, value) {
    if (noMulti) return void (replaying && mirror(node, prop, value, true));
    if (node !== selected) return;
    if (multi.length > 1) {
      noMulti = true;
      try {
        for (const m of multi) if (m !== node) setStyle(m, prop, value);
      } finally {
        noMulti = false;
      }
    } else mirror(node, prop, value);
  }
  function toggleSelect(t) {
    blurField();
    if (multi.includes(t)) {
      multi = multi.filter((m) => m !== t);
      if (!multi.length) return deselect();
      if (t === selected) selected = multi[multi.length - 1];
    } else {
      multi = multi.filter((m) => !m.contains(t) && !t.contains(m));
      multi.push(t);
      selected = t;
    }
    ruleCache = null;
    inst = null;
    hideHover();
    render();
    placeSel();
  }
  var inst = null;
  var mainGroups = /* @__PURE__ */ new Set();
  var groupKey = (n) => n.getAttribute("data-component") ? `c:${n.getAttribute("data-component")}` : `k:${n.tagName}.${classKey(n)}`;
  var isMain = (n) => mainGroups.has(groupKey(n));
  var modifiers = /* @__PURE__ */ new Map();
  var isModifier = (c) => /--\d+$/.test(c);
  var classKey = (n) => Array.from(n.classList).filter((c) => !isModifier(c)).sort().join(" ");
  function instancesOf(n) {
    if (inst?.n === n) return inst.list;
    let list = [n];
    const comp = n.getAttribute("data-component");
    if (comp) {
      list = Array.from(document.querySelectorAll(`[data-component="${CSS.escape(comp)}"]`)).filter((e) => e.tagName === n.tagName);
    } else if (classKey(n)) {
      const key = classKey(n);
      const owner = owners(n)[0]?.name ?? "";
      const first = Array.from(n.classList).find((c) => !isModifier(c)) ?? "";
      list = Array.from(document.getElementsByClassName(first)).filter(
        (e) => e instanceof HTMLElement && e.tagName === n.tagName && classKey(e) === key && !isOwn(e) && (owners(e)[0]?.name ?? "") === owner
      );
    }
    if (!list.includes(n)) list = [n];
    inst = { n, list };
    return list;
  }
  var instanceName = (n) => n.getAttribute("data-component") ?? short(n).replace(/\.[\w-]+--\d+/g, "");
  var isOne = (n) => instancesOf(n).length > 1 && !isMain(compCtx(n)?.root ?? n);
  function compCtx(n) {
    const ups = [];
    for (let x = n; x && x !== document.body && x !== document.documentElement; x = x.parentElement) {
      if (isOwn(x)) return null;
      ups.push(x);
    }
    const at = (x) => {
      const list = x === n ? instancesOf(n) : groupOf(x);
      return list.length > 1 ? { root: x, list, index: list.indexOf(x) } : null;
    };
    for (const x of ups) if (x.hasAttribute("data-component")) {
      const c = at(x);
      if (c) return c;
    }
    for (const x of ups) {
      const c = x.hasAttribute("data-component") ? null : at(x);
      if (c) return c;
    }
    return null;
  }
  function groupOf(x) {
    const keep = inst;
    inst = null;
    const list = instancesOf(x);
    inst = keep;
    return list;
  }
  var kids = (p) => Array.from(p.children).filter((c) => !c.hasAttribute(ATTR));
  function relPath(root, e) {
    const out = [];
    for (let x = e; x !== root; x = x.parentElement) out.unshift({ i: kids(x.parentElement).indexOf(x), tag: x.tagName, cls: classKey(x) });
    return out;
  }
  function follow(root, rel) {
    let x = root;
    for (const s of rel) {
      const c = kids(x)[s.i];
      if (!c || c.tagName !== s.tag || classKey(c) !== s.cls) return null;
      x = c;
    }
    return x;
  }
  function acrossInstances(els) {
    const ctx = els.length ? compCtx(els[0]) : null;
    if (!ctx || !isMain(ctx.root) || els.some((e) => e === ctx.root || !ctx.root.contains(e))) return null;
    const rels = els.map((e) => relPath(ctx.root, e));
    const groups = [];
    for (const [k, r] of ctx.list.entries()) {
      const g = rels.map((rel) => follow(r, rel));
      if (g.some((x) => !x)) return { error: `instance ${k + 1} of ${ctx.list.length} has a different structure, so nothing was changed. Switch to Instance to change only this one` };
      groups.push(g);
    }
    return { groups, list: ctx.list, mine: ctx.index };
  }
  var mirrors = /* @__PURE__ */ new Map();
  function mirror(n, prop, value, replay = false) {
    if (!isMain(compCtx(n)?.root ?? n) || modifiers.has(n)) return;
    if (!replay && (n !== selected || multi.length > 1)) return;
    for (const m of instancesOf(n)) {
      if (m === n) continue;
      let mm = mirrors.get(m);
      if (!mm) mirrors.set(m, mm = /* @__PURE__ */ new Map());
      let o = mm.get(prop);
      if (!o) mm.set(prop, o = { inline: m.style.getPropertyValue(prop), priority: m.style.getPropertyPriority(prop) });
      if (value) m.style.setProperty(prop, value, "important");
      else {
        restore(m, prop, o);
        mm.delete(prop);
      }
    }
  }
  function setScope(n, one) {
    const live = [...edits.get(n) ?? []].filter(([, r]) => r.to !== null);
    if (one) {
      for (const [p] of live) mirror(n, p, "");
      mainGroups.delete(groupKey(n));
    } else {
      mainGroups.add(groupKey(n));
      for (const [p, r] of live) mirror(n, p, r.to ?? "");
      flashEls(groupOf(n));
    }
    render();
  }
  function flashMatches(selector) {
    let els = [];
    try {
      els = Array.from(document.querySelectorAll(selector)).filter((e) => !isOwn(e)).slice(0, 60);
    } catch {
      return;
    }
    if (els.length >= 2) flashEls(els);
  }
  function flashEls(els) {
    for (const e of els.slice(0, 60)) {
      const r = e.getBoundingClientRect();
      const b = el("div", "flash");
      Object.assign(b.style, { top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px` });
      document.body.append(b);
      requestAnimationFrame(() => b.classList.add("on"));
      setTimeout(() => b.remove(), 1100);
    }
  }
  function srcTarget(n) {
    const out = [];
    for (let x = n; x !== document.body; ) {
      const p = x.parentElement;
      if (!p || x.getRootNode() !== document) return null;
      out.unshift({ tag: x.tagName.toLowerCase(), i: Array.from(p.children).filter((c) => !c.hasAttribute(ATTR)).indexOf(x) });
      x = p;
    }
    return out.length ? { path: out, cls: n.getAttribute("class") ?? "", id: n.id } : null;
  }
  var pageStyles = () => Array.from(document.querySelectorAll("style")).filter((s) => !s.hasAttribute(ATTR) && !s.hasAttribute("data-vite-dev-id"));
  function ruleHome(n) {
    for (const h of n ? rulesFor(n).slice().reverse() : []) {
      const src = byClass(n, h.matched) && !isUtility(h.matched) ? sourceOf(h.sheet) : null;
      if (src) return { ...src, sheet: h.sheet };
    }
    const list = pageStyles();
    const last = list[list.length - 1];
    return { file: location.pathname, styleIndex: Math.max(0, list.length - 1), sheet: last?.sheet ?? null };
  }
  var previewSheet = null;
  function previewRules() {
    if (!previewSheet) {
      const st2 = document.createElement("style");
      st2.setAttribute(ATTR, "preview");
      document.head.append(st2);
      previewSheet = st2.sheet;
    }
    return previewSheet;
  }
  function addCssRule(sheet, text) {
    const sh = sheet ?? previewRules();
    if (!sh) return null;
    try {
      const i = sh.insertRule(text, sh.cssRules.length);
      return { sheet: sh, rule: sh.cssRules[i] };
    } catch {
      return null;
    }
  }
  function dropCssRule(r) {
    if (!r) return;
    const i = Array.from(r.sheet.cssRules).indexOf(r.rule);
    if (i >= 0) r.sheet.deleteRule(i);
  }
  async function addModifier(n, url, props, step, added, extra) {
    const m = edits.get(n);
    const live = props.filter((p) => m?.get(p)?.to != null);
    if (!live.length) return 0;
    const t = srcTarget(n);
    const base = Array.from(n.classList).find((c) => !isModifier(c));
    const why = !t ? "the element is inside a shadow root" : !base ? "the element has no class to extend" : "";
    if (why) {
      setStatus("preview", PREVIEW(why), "Preview only");
      return 0;
    }
    const decls = [];
    for (const p of live) {
      const fam = FAMILY[p];
      const composed = fam ? composeFamily(n, fam) : null;
      if (composed) {
        if (!decls.some((d) => d.prop === fam)) decls.push({ prop: fam, value: composed });
      } else decls.push({ prop: p, value: m.get(p).to });
    }
    const home = ruleHome(n);
    const res = await post(url, {
      op: "modifier",
      file: location.pathname,
      target: t,
      base,
      n: instancesOf(n).indexOf(n) + 1,
      decls,
      rule: { file: home.file, styleIndex: home.styleIndex, fsPath: home.fsPath }
    });
    if (!res.ok || !res.name) {
      setStatus("preview", PREVIEW(`\u201COnly this one\u201D can't be saved: ${res.reason ?? "unknown error"}`), "Preview only");
      return 0;
    }
    const name = res.name;
    const target = { file: home.file, styleIndex: home.styleIndex, fsPath: home.fsPath, selector: `.${base}.${name}`, occurrence: 0 };
    const css = addCssRule(home.sheet, `.${base}.${name} { ${decls.map((d) => `${d.prop}: ${d.value};`).join(" ")} }`);
    const on = () => {
      n.classList.add(name);
      modifiers.set(n, { name, target });
    };
    const off = () => {
      n.classList.remove(name);
      modifiers.delete(n);
    };
    on();
    const where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
    decls.forEach((d) => {
      const k2 = record(n, target, { prop: d.prop, value: d.value, edits: live.filter((p) => (FAMILY[p] ?? p) === d.prop) }, { prop: d.prop, actual: d.prop, previous: null }, where);
      if (k2) added.push([k2, null]);
    });
    live.forEach(step);
    extra.push({
      undo: () => {
        off();
        dropCssRule(css);
      },
      redo: on
    });
    setStatus("saved", `Saved to ${where} \u2713 \u2014 only this one (.${name})`, `Saved \u2713 .${name}`);
    return res.writes ?? 1;
  }
  var domOrder = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  async function wrapSelection() {
    const els = multi.slice().sort(domOrder);
    if (!els.length) return flash("Select elements to wrap (Shift+click adds to the selection).");
    if (els.length === 1 && displayKind(els[0]) === "other") {
      const btn = panel.querySelector('[data-action="al-add"]');
      return btn ? onAction("al-add", btn) : void 0;
    }
    const parent = els[0].parentElement;
    if (!parent || els.some((e) => e.parentElement !== parent)) return flash("Wrap needs elements with the same parent.");
    const across = acrossInstances(els);
    if (across && "error" in across) return flash(`Main component: ${across.error}.`), setStatus("error", `Not wrapped \u2014 ${across.error}.`, "Not wrapped");
    const groups = across ? across.groups : [els];
    const mine = across ? across.mine : 0;
    blurField();
    const rs = els.map((e) => e.getBoundingClientRect());
    const pairs = rs.slice(1).map((r, i) => [rs[i], r]);
    const sideBySide = pairs.every(([a, b]) => b.left >= a.right - 1);
    const stacked = pairs.every(([a, b]) => b.top >= a.bottom - 1);
    const row2 = sideBySide || !stacked;
    const gaps = pairs.map(([a, b]) => row2 ? b.left - a.right : b.top - a.bottom);
    const gap = Math.max(0, Math.round(gaps.reduce((x, y) => x + y, 0) / (gaps.length || 1)));
    const near = (vals) => vals.every((v) => Math.abs(v - vals[0]) <= 1);
    const align = row2 ? near(rs.map((r) => r.top)) ? "flex-start" : near(rs.map((r) => r.top + r.height / 2)) ? "center" : near(rs.map((r) => r.bottom)) ? "flex-end" : "flex-start" : near(rs.map((r) => r.left)) ? "flex-start" : near(rs.map((r) => r.left + r.width / 2)) ? "center" : near(rs.map((r) => r.right)) ? "flex-end" : "flex-start";
    const decls = [
      { prop: "display", value: "flex" },
      { prop: "flex-direction", value: row2 ? "row" : "column" },
      { prop: "gap", value: `${gap}px` },
      { prop: "align-items", value: align }
    ];
    const home = ruleHome(parent === document.body ? null : parent);
    const url = await applyEndpoint();
    const targets = groups.map((g) => g.map(srcTarget));
    let name = "";
    let steps = 0;
    let reason = !url ? "the apply server isn't running" : targets.some((g) => g.some((t) => !t)) ? "the elements are inside a shadow root" : "";
    let where = "";
    if (!reason) {
      const rule = { file: home.file, styleIndex: home.styleIndex, fsPath: home.fsPath };
      const res = await post(url, { op: "wrap", file: location.pathname, ...groups.length > 1 ? { groups: targets } : { targets: targets[0] }, decls, rule });
      if (res.ok && res.name) {
        name = res.name;
        steps = res.writes ?? 1;
        where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
      } else reason = res.reason ?? "unknown error";
    }
    if (!name) {
      let k = 1;
      while (document.querySelector(`.auto-layout-${k}`)) k++;
      name = `auto-layout-${k}`;
    }
    const wraps = groups.map((g) => {
      const w = document.createElement("div");
      w.className = name;
      const p = g[0].parentElement;
      return { g, w, p, places: g.map((e) => ({ e, next: e.nextSibling })) };
    });
    const ruleText = `.${name} { ${decls.map((d) => `${d.prop}: ${d.value};`).join(" ")} }`;
    let css = null;
    const doWrap = () => {
      for (const { g, w, p } of wraps) {
        p.insertBefore(w, g[0]);
        w.append(...g);
      }
      css = addCssRule(steps ? home.sheet : null, ruleText);
    };
    const unwrap = () => {
      for (const { w, p, places } of wraps) {
        for (const { e, next } of places.slice().reverse()) p.insertBefore(e, next && next.parentNode === p ? next : w);
        w.remove();
      }
      dropCssRule(css);
    };
    doWrap();
    pushHistory({ label: groups.length > 1 ? `wrap in auto layout (${groups.length} instances)` : "wrap in auto layout", steps, undo: unwrap, redo: doWrap });
    select(wraps[mine].w);
    if (groups.length > 1) flashEls(wraps.map((x) => x.w));
    if (reason) {
      setStatus("preview", PREVIEW(reason), "Preview only");
      copy(`${describe(wraps[mine].w)}
Requested: wrap these elements in <div class="${name}"> with ${ruleText}${groups.length > 1 ? `, in all ${groups.length} instances` : ""}`);
    } else setStatus("saved", `Wrapped in .${name}${groups.length > 1 ? ` in all ${groups.length} instances` : ""} \u2014 ${where} \u2713`, `Saved \u2713 .${name}`);
  }
  async function deleteSelection() {
    let els = multi.slice().sort(domOrder);
    if (!els.length) return;
    const across = acrossInstances(els);
    if (across && "error" in across) return flash(`Main component: ${across.error}.`), setStatus("error", `Not deleted \u2014 ${across.error}.`, "Not deleted");
    if (across) {
      els = across.groups.flat().sort(domOrder);
      flashEls(across.list);
    }
    const targets = els.map(srcTarget);
    const url = await applyEndpoint();
    let steps = 0;
    let where = "";
    let reason = !url ? "the apply server isn't running" : targets.some((t) => !t) ? "the element is inside a shadow root" : "";
    if (!reason) {
      const res = await post(url, { op: "delete", file: location.pathname, targets });
      if (res.ok) {
        steps = res.writes ?? 1;
        where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
      } else reason = res.reason ?? "unknown error";
    }
    if (reason) copy(els.map((e) => `${describe(e)}
Requested: delete this element in source.`).join("\n\n"));
    const places = els.map((e) => ({ e, parent: e.parentNode, next: e.nextSibling }));
    deselect();
    const remove = () => els.forEach((e) => e.remove());
    remove();
    pushHistory({
      label: "delete",
      steps,
      undo: () => places.slice().reverse().forEach(({ e, parent, next }) => parent?.insertBefore(e, next && next.parentNode === parent ? next : null)),
      redo: remove
    });
    const all = across ? ` in all ${across.list.length} instances` : "";
    flash(reason ? `Preview only \u2014 ${reason}. Removed from the page${all}; a reference is copied for Claude. \u2318Z brings it back.` : `Deleted${all} from ${where} \u2713 \u2014 \u2318Z to undo`);
  }
  var history = [];
  var future = [];
  function pushHistory(h) {
    history.push(h);
    if (history.length > 100) history.shift();
    future.length = 0;
  }
  function undoRedo(redo) {
    blurField();
    flushSoon();
    enqueue(async () => {
      const from = redo ? future : history;
      const h = from.pop();
      const word = redo ? "Redo" : "Undo";
      if (!h) {
        const url = !redo ? await applyEndpoint() : null;
        const res = url ? await post(url, { op: "undo" }) : null;
        if (res?.ok) return location.reload();
        return flash(`Nothing to ${word.toLowerCase()}.`);
      }
      if (h.steps) {
        const url = await applyEndpoint();
        const res = url ? await post(url, { op: redo ? "redo" : "undo", count: h.steps }) : { ok: false, reason: "the apply server isn't running" };
        if (!res.ok) {
          from.push(h);
          return setStatus("error", `${word} failed \u2014 ${res.reason}`, `${word} failed`), flash(`${word} failed \u2014 ${res.reason}`);
        }
      }
      replaying = true;
      try {
        if (redo) h.redo();
        else h.undo();
      } finally {
        replaying = false;
      }
      (redo ? history : future).push(h);
      ruleCache = null;
      if (selected && !selected.isConnected) deselect();
      render();
      placeSel();
      flash(`${redo ? "Redone" : "Undone"}: ${h.label}${h.steps ? " (file too)" : ""}`);
      setStatus("saved", `${redo ? "Redone" : "Undone"}: ${h.label} \u2713`);
    });
  }
  function editable(t) {
    return t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  }
  var libs = [];
  var libsState = "idle";
  var figmaTokenSet = true;
  var libUi = { open: false, url: "", busy: "", error: "", needsToken: false, pendingUrl: "", token: "" };
  var pop = null;
  var pageLibCache = null;
  var colorIdx = null;
  var SPACING_FIELDS = /* @__PURE__ */ new Set(["gap", "ph", "pv", "pt", "pr", "pb", "pl"]);
  var RADIUS_FIELDS = /* @__PURE__ */ new Set(["radius", "r1", "r2", "r3", "r4"]);
  var SOURCE = { figma: "Figma", tokens: "Tokens", css: "CSS", page: "Web page", here: "This page", "claude-mcp": "Figma" };
  var viaBadge = (l) => l.source === "claude-mcp" ? '<em class="ep-badge" title="Loaded by Claude with the Figma MCP connector">via Claude</em>' : "";
  var libsChanged = () => {
    colorIdx = null;
  };
  async function libBase() {
    const u = await applyEndpoint();
    return u ? u.replace(/\/apply$/, "") : null;
  }
  async function loadLibs() {
    libsState = "loading";
    const base = await libBase();
    if (!base) {
      libsState = "none";
      return queueRender();
    }
    try {
      const r = await fetch(`${base}/libraries`);
      const j = await r.json();
      libs = Array.isArray(j?.libraries) ? j.libraries : [];
      links = j?.links && typeof j.links === "object" ? j.links : {};
      figmaTokenSet = j?.figmaToken !== false;
      libsState = "loaded";
      if (compsOn) wantThumbs(allComps());
    } catch {
      libsState = "none";
    }
    libsChanged();
    queueRender();
  }
  async function libPost(path2, body) {
    const base = await libBase();
    if (!base) return { ok: false, reason: "the apply server isn't running \u2014 libraries need it" };
    return await post(`${base}${path2}`, body);
  }
  function pageLib() {
    if (pageLibCache) return pageLibCache;
    const lib = { id: "here", name: "This page", source: "here", url: location.href, colors: [], text: [], spacing: [], radius: [], components: [] };
    const names = /* @__PURE__ */ new Set();
    const walk = (rules) => {
      for (const r of Array.from(rules)) {
        if (r instanceof CSSStyleRule) {
          if (!/(^|,)\s*(:root|html)\s*(,|$)/.test(r.selectorText)) continue;
          for (let i = 0; i < r.style.length; i++) if (r.style[i].startsWith("--")) names.add(r.style[i]);
        } else if ("cssRules" in r) {
          try {
            walk(r.cssRules);
          } catch {
          }
        }
      }
    };
    for (const sh of Array.from(document.styleSheets)) {
      if (sh.ownerNode?.hasAttribute?.(ATTR)) continue;
      try {
        walk(sh.cssRules);
      } catch {
      }
    }
    const cs = getComputedStyle(document.documentElement);
    for (const name of names) {
      const value = cs.getPropertyValue(name).trim();
      if (!value) continue;
      const short2 = name.slice(2);
      const k = libKind(short2);
      if (isColorText(value)) lib.colors.push({ name: short2, value, cssVar: name });
      else if (k === "font") lib.text.push({ name: short2, fontFamily: value, cssVar: name });
      else if (k === "fontSize" && isLen(value)) lib.text.push({ name: short2, fontSize: value, cssVar: name });
      else if (k === "radius" && isLen(value)) lib.radius.push({ name: short2, value, cssVar: name });
      else if (k === "spacing" && isLen(value)) lib.spacing.push({ name: short2, value, cssVar: name });
    }
    return pageLibCache = lib;
  }
  var isColorText = (v) => /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v) || /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i.test(v);
  var isLen = (v) => /^-?(?:\d*\.)?\d+(?:px|rem|em)?$/i.test(v.trim());
  function libKind(name) {
    const n = name.toLowerCase();
    if (/radius|rounded|corner/.test(n)) return "radius";
    if (/font-?family|typeface|(^|[-_/.])fonts?($|[-_/.])/.test(n) && !/size|weight|height|spacing/.test(n)) return "font";
    if (/(font|text)[-_/.]?size|(^|[-_/.])fs[-_/.]/.test(n)) return "fontSize";
    if (/spac|gap|gutter|pad|margin|inset|(^|[-_/.])(s|sp)[-_/.]?\d/.test(n)) return "spacing";
    return "";
  }
  var allLibs = () => [...libs, pageLib()];
  var libHas = (k) => allLibs().some((l) => l[k].length > 0);
  var colorKey = (v) => {
    const c = rgba(v);
    return c ? `${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${Math.round(c[3] * 100)}` : null;
  };
  function matchColor(v) {
    if (!colorIdx) {
      colorIdx = /* @__PURE__ */ new Map();
      for (const lib of allLibs()) {
        for (const c of lib.colors) {
          const k2 = colorKey(c.value);
          if (k2 && !colorIdx.has(k2)) colorIdx.set(k2, { lib, c });
        }
      }
    }
    const k = colorKey(v);
    return k ? colorIdx.get(k) ?? null : null;
  }
  var colorByName = (name) => {
    const t = name.trim().toLowerCase();
    for (const lib of allLibs()) for (const c of lib.colors) if (c.name.toLowerCase() === t) return c;
    return null;
  };
  var definedVar = (v) => !!v && /^--[\w-]+$/.test(v) && getComputedStyle(document.documentElement).getPropertyValue(v).trim() !== "";
  var tokenCss = (t, raw = t.value ?? "") => definedVar(t.cssVar) ? `var(${t.cssVar})` : raw;
  var firstFamily = (f) => f.split(",")[0].trim().replace(/^["']|["']$/g, "").toLowerCase();
  var pxOf = (v) => {
    if (!v) return NaN;
    const m = /^(-?\d*\.?\d+)(px|rem)?$/.exec(v.trim());
    if (!m) return NaN;
    return m[2] === "rem" ? parseFloat(m[1]) * parseFloat(getComputedStyle(document.documentElement).fontSize) : parseFloat(m[1]);
  };
  function matchTextStyle(cs) {
    let best = null;
    for (const lib of allLibs()) {
      for (const [i, t] of lib.text.entries()) {
        let score = 0;
        if (t.fontFamily) {
          if (firstFamily(t.fontFamily) !== firstFamily(cs.fontFamily)) continue;
          score++;
        }
        if (t.fontSize) {
          if (Math.abs(pxOf(t.fontSize) - parseFloat(cs.fontSize)) > 0.5) continue;
          score++;
        }
        if (t.fontWeight) {
          if (String(t.fontWeight) !== String(Math.round(parseFloat(cs.fontWeight)))) continue;
          score++;
        }
        const fs = parseFloat(cs.fontSize);
        if (t.lineHeight) {
          const want = t.lineHeight === "normal" ? NaN : /^\d*\.?\d+$/.test(t.lineHeight) ? parseFloat(t.lineHeight) * fs : /%$/.test(t.lineHeight) ? parseFloat(t.lineHeight) / 100 * fs : pxOf(t.lineHeight);
          const have = cs.lineHeight === "normal" ? NaN : parseFloat(cs.lineHeight);
          if (!(isNaN(want) && isNaN(have)) && !(Math.abs(want - have) <= 0.5)) continue;
          score++;
        }
        if (t.letterSpacing) {
          const want = /em$/.test(t.letterSpacing) ? parseFloat(t.letterSpacing) * fs : parseFloat(t.letterSpacing) || 0;
          const have = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing);
          if (Math.abs(want - have) > 0.05) continue;
          score++;
        }
        if (score && (!best || score > best.score)) best = { lib, i, score };
      }
    }
    return best;
  }
  var fontInLibs = (cs) => allLibs().some((l) => l.text.some((t) => t.fontFamily && firstFamily(t.fontFamily) === firstFamily(cs.fontFamily)));
  function matchComponent(n) {
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const ctx = compCtx(n);
    const ownerName = !ctx || ctx.root === n ? owners(n).find((o) => !o.library)?.name : void 0;
    const names = [ownerName, n.getAttribute("data-component"), ...Array.from(n.classList).filter((c) => !isModifier(c))].filter(Boolean).map((x) => norm(x));
    if (!names.length) return null;
    for (const lib of libs) for (const c of lib.components) if (names.includes(norm(c.name))) return { lib, name: c.name, description: c.description };
    return null;
  }
  var offDot = (what) => `<i class="ep-off" title="${esc(what)} isn't in any attached library"></i>`;
  var libBtn = (action, forKey, title) => `<button type="button" class="ep-lb" data-action="${action}" data-for="${forKey}" title="${esc(title)}">${I.lib}</button>`;
  function suggestBtn(f) {
    if (SPACING_FIELDS.has(f) && libHas("spacing")) return libBtn("suggest", f, "Spacing from your libraries");
    if (RADIUS_FIELDS.has(f) && libHas("radius")) return libBtn("suggest", f, "Radius from your libraries");
    return "";
  }
  function textStyleRow(cs) {
    const withText = allLibs().filter((l) => l.text.length);
    if (!withText.length) return "";
    const cur = matchTextStyle(cs);
    const curKey = cur ? `${cur.lib.id}:${cur.i}` : "";
    const groups = withText.map((l) => `<optgroup label="${esc(l.name)}">${l.text.map((t, i) => `<option value="${esc(`${l.id}:${i}`)}"${`${l.id}:${i}` === curKey ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</optgroup>`).join("");
    return `<div class="ep-row"><div class="ep-f ep-dd ep-ts ep-span2" title="Text style: family, size, weight, line height and letter spacing in one change"><span class="ep-ic">${I.tstyle}</span><select data-sel="ts" data-key="dd-ts"><option value=""${curKey ? "" : " selected"}>No text style</option>${groups}</select></div><span></span></div>`;
  }
  function applyTextStyle(n, key) {
    const [id, i] = [key.slice(0, key.lastIndexOf(":")), Number(key.slice(key.lastIndexOf(":") + 1))];
    const t = allLibs().find((l) => l.id === id)?.text[i];
    if (!t) return render();
    const only = [t.fontFamily, t.fontSize, t.fontWeight, t.lineHeight, t.letterSpacing].filter(Boolean).length === 1;
    const map = {};
    if (t.fontFamily) map["font-family"] = only ? tokenCss(t, t.fontFamily) : t.fontFamily;
    if (t.fontSize) map["font-size"] = only ? tokenCss(t, t.fontSize) : t.fontSize;
    if (t.fontWeight) map["font-weight"] = String(t.fontWeight);
    if (t.lineHeight) map["line-height"] = t.lineHeight;
    if (t.letterSpacing) map["letter-spacing"] = t.letterSpacing;
    change(n, map);
    flash(`Text style \u201C${t.name}\u201D applied \u2014 \u2318Z to undo`);
  }
  function counts(l) {
    const parts = [[l.colors.length, "colors"], [l.text.length, "text"], [l.spacing.length, "spacing"], [l.radius.length, "radius"], [l.components.length, "components"]];
    const s = parts.filter(([k]) => k).map(([k, w]) => `${k} ${k === 1 && w === "colors" ? "color" : k === 1 && w === "components" ? "component" : w}`).join(" \xB7 ");
    return s || (l.source === "here" ? "no CSS variables" : "empty");
  }
  function libSec() {
    if (libsState === "idle") void loadLibs();
    const open2 = libUi.open;
    const count = libs.length ? `<em class="ep-count">${libs.length}</em>` : "";
    const headBtn = `<button type="button" class="ep-fold${open2 ? " on" : ""}" data-action="libs-toggle" aria-expanded="${open2}" title="Design libraries: Figma, tokens.json, CSS or a web page">${I.chev}<span>Libraries</span>${count}</button>`;
    if (!open2) return `<section class="ep-sec ep-libs ep-empty" data-sec="libs"><div class="ep-sh">${headBtn}</div></section>`;
    const busyNew = libUi.busy === "new";
    const add = `<div class="ep-libadd"><div class="ep-f"><span class="ep-ic">${I.link}</span><input data-lib="url" data-key="lib-url" placeholder="Figma, tokens.json, CSS or page URL" value="${esc(libUi.url)}" spellcheck="false" autocomplete="off"></div><button type="button" class="ep-btn" data-action="lib-analyze"${busyNew ? " disabled" : ""}>${busyNew ? '<i class="ep-spin"></i>' : ""}<span>Analyze</span></button></div>`;
    const err = libUi.error ? `<div class="ep-liberr">${esc(libUi.error)}</div>` : "";
    const token = libUi.needsToken ? `<div class="ep-libtok"><div class="ep-note" title="Figma \u2192 Settings \u2192 Security \u2192 personal access token (file read). Saved on this computer only, in ~/.claude/element-picker/figma-token.">Figma token \u2014 saved on this computer only</div><div class="ep-libadd"><div class="ep-f"><span class="ep-ic">${I.key}</span><input type="password" data-lib="token" data-key="lib-token" placeholder="figd_\u2026" value="${esc(libUi.token)}" autocomplete="off"></div><button type="button" class="ep-btn" data-action="lib-token">Save</button></div></div>` : "";
    const rows = [...libs, pageLib()].map((l) => {
      const busy = libUi.busy === l.id;
      const notes = (l.notes ?? []).map((x) => `<span class="ep-libnote" title="${esc(x)}">${esc(x)}</span>`).join("");
      const btns = `<button type="button" class="ep-ib" data-action="lib-refresh" data-id="${esc(l.id)}" title="${l.source === "here" ? "Read this page again" : "Analyze again"}">${busy ? '<i class="ep-spin"></i>' : I.refresh}</button>` + (l.source === "here" ? "" : `<button type="button" class="ep-ib" data-action="lib-remove" data-id="${esc(l.id)}" title="Remove this library">${I.x}</button>`);
      return `<div class="ep-lib" data-id="${esc(l.id)}"><span class="ep-libic">${I[l.source === "claude-mcp" ? "src_figma" : `src_${l.source}` in I ? `src_${l.source}` : "src_page"]}</span><div class="ep-libt"><b title="${esc(l.url)}">${esc(l.name)} ${viaBadge(l)}</b><span>${esc(`${SOURCE[l.source] ?? l.source} \xB7 ${counts(l)}`)}</span>${notes}</div>${btns}</div>`;
    }).join("");
    const none = libsState === "none" ? `<div class="ep-note">Apply server not running</div>` : "";
    return `<section class="ep-sec ep-libs" data-sec="libs"><div class="ep-sh">${headBtn}</div>${add}${err}${token}<div class="ep-liblist">${rows}</div>${none}</section>`;
  }
  function popHtml(n) {
    if (!pop) return "";
    if (pop.kind === "sw") {
      const cur = getComputedStyle(n).getPropertyValue(COLORS[pop.c]);
      const curKey = colorKey(cur);
      const groups2 = allLibs().filter((l) => l.colors.length).map(
        (l) => `<div class="ep-pg"><div class="ep-pgh">${esc(l.name)}</div>` + l.colors.filter((c) => colorKey(c.value)).map((c) => {
          const on = colorKey(c.value) === curKey;
          return `<button type="button" class="ep-swr${on ? " on" : ""}" data-action="pick-sw" data-id="${esc(l.id)}" data-i="${l.colors.indexOf(c)}" title="${esc(`${c.name} \u2014 ${c.value}${c.cssVar ? ` (${c.cssVar})` : ""}`)}"><i style="--c:${esc(c.value)}"></i><span>${esc(c.name)}</span><em>${esc(c.value)}</em></button>`;
        }).join("") + `</div>`
      ).join("");
      return `<div class="ep-pop" data-pop="sw">${groups2}</div>`;
    }
    const kind = RADIUS_FIELDS.has(pop.f) ? "radius" : "spacing";
    const groups = allLibs().filter((l) => l[kind].length).map(
      (l) => `<div class="ep-pg"><div class="ep-pgh">${esc(l.name)}</div><div class="ep-chips">` + l[kind].map((d, i) => `<button type="button" class="ep-sp" data-action="pick-sp" data-id="${esc(l.id)}" data-i="${i}" title="${esc(`${d.name} \u2014 ${d.value}`)}"><b>${esc(d.value)}</b><span>${esc(d.name)}</span></button>`).join("") + `</div></div>`
    ).join("");
    return `<div class="ep-pop" data-pop="sp">${groups}</div>`;
  }
  function placePop() {
    const p = panel.querySelector(".ep-pop");
    if (!p || !pop) return;
    const btn = panel.querySelector(`[data-action="${pop.kind === "sw" ? "swatches" : "suggest"}"][data-for="${pop.kind === "sw" ? pop.c : pop.f}"]`);
    const anchor = btn?.closest(".ep-row") ?? btn;
    if (!anchor) return void (pop = null), p.remove();
    const pr = panel.getBoundingClientRect();
    const ar = anchor.getBoundingClientRect();
    p.style.top = `${ar.bottom - pr.top + panel.scrollTop + 4}px`;
  }
  function libAction(a, el2) {
    const n = selected;
    const id = el2.dataset.id ?? "";
    switch (a) {
      case "libs-toggle":
        libUi.open = !libUi.open;
        store.set("libs", libUi.open ? "open" : "closed");
        render();
        if (libUi.open) panel.querySelector('input[data-lib="url"]')?.focus();
        return true;
      case "lib-analyze": {
        const input = panel.querySelector('input[data-lib="url"]');
        void libAnalyze((input?.value ?? libUi.url).trim());
        return true;
      }
      case "lib-token":
        void libSaveToken();
        return true;
      case "lib-refresh":
        if (id === "here") {
          pageLibCache = null;
          libsChanged();
          render();
          flash("Read this page\u2019s CSS variables again.");
        } else void libAnalyze("", id);
        return true;
      case "lib-remove":
        void (async () => {
          const res = await libPost("/library/remove", { id });
          if (res.ok) libs = libs.filter((l) => l.id !== id);
          else libUi.error = res.reason ?? "could not remove it";
          libsChanged();
          render();
        })();
        return true;
      case "swatches":
      case "suggest": {
        const key = el2.dataset.for ?? "";
        const same2 = pop && (pop.kind === "sw" ? pop.c : pop.f) === key && pop.kind === "sw" === (a === "swatches");
        pop = same2 ? null : a === "swatches" ? { kind: "sw", c: key } : { kind: "sp", f: key };
        render();
        return true;
      }
      case "pick-sw": {
        const c = allLibs().find((l) => l.id === id)?.colors[Number(el2.dataset.i)];
        const which = pop?.kind === "sw" ? pop.c : "";
        pop = null;
        if (n && c && which) change(n, { [COLORS[which]]: tokenCss(c) });
        else render();
        return true;
      }
      case "pick-sp": {
        const f = pop?.kind === "sp" ? pop.f : "";
        const kind = RADIUS_FIELDS.has(f) ? "radius" : "spacing";
        const d = allLibs().find((l) => l.id === id)?.[kind][Number(el2.dataset.i)];
        pop = null;
        if (n && d && f) change(n, Object.fromEntries(NF[f].props.map((p) => [p, tokenCss(d)])));
        else render();
        return true;
      }
    }
    return false;
  }
  async function libAnalyze(url, id = "") {
    if (!id && !url) {
      libUi.error = "Paste a Figma file, tokens.json, CSS file or web page URL.";
      return render();
    }
    libUi.busy = id || "new";
    libUi.error = "";
    if (!id) libUi.url = url;
    render();
    const res = id ? await libPost("/library/refresh", { id }) : await libPost("/library/analyze", { url });
    libUi.busy = "";
    if (res.ok && res.library) {
      const lib = res.library;
      libs = [...libs.filter((l) => l.id !== lib.id), lib];
      libUi.url = "";
      libUi.needsToken = false;
      libUi.pendingUrl = "";
      libsState = "loaded";
      for (const k of [...thumbs.keys()]) if (k.startsWith(`${lib.id}:`) && thumbs.get(k) === "x") thumbs.delete(k);
      wantThumbs(allComps().filter((x) => x.lib.id === lib.id));
      flash(`Library ${id ? "updated" : "added"}: ${lib.name} \u2014 ${counts(lib)}`);
    } else {
      libUi.error = res.reason ?? "analysis failed";
      libUi.needsToken = !!res.needsToken;
      libUi.pendingUrl = res.needsToken ? url || (libs.find((l) => l.id === id)?.url ?? "") : "";
    }
    libsChanged();
    render();
  }
  async function libSaveToken() {
    const input = panel.querySelector('input[data-lib="token"]');
    const token = (input?.value ?? libUi.token).trim();
    libUi.token = "";
    if (input) input.value = "";
    if (!token) {
      libUi.error = "Paste the token first.";
      return render();
    }
    const res = await libPost("/library/figma-token", { token });
    if (!res.ok) {
      libUi.error = res.reason ?? "the token was not saved";
      return render();
    }
    libUi.needsToken = false;
    libUi.error = "";
    figmaTokenSet = true;
    if (libUi.pendingUrl) await libAnalyze(libUi.pendingUrl);
    else render();
  }
  function parentTarget(p) {
    return p === document.body ? { path: [], cls: p.getAttribute("class") ?? "", id: p.id } : srcTarget(p);
  }
  function planMove(els, parent, before) {
    if (els.some((e) => e === parent || e.contains(parent))) return { error: "an element can't move into itself" };
    if (parent === document.documentElement || parent === document.head) return { error: "that is not a place in the page" };
    const ctx = compCtx(els[0]);
    const inside = !!ctx && els.every((e) => e !== ctx.root && ctx.root.contains(e));
    if (!ctx || !inside || !isMain(ctx.root)) return { groups: [{ els, parent, before }], across: false };
    if (!(parent === ctx.root || ctx.root.contains(parent))) {
      return { error: "in Main component mode an element can only move inside its component. Switch to Instance to move it out of this one" };
    }
    const relEls = els.map((e) => relPath(ctx.root, e));
    const relP = relPath(ctx.root, parent);
    const relB = before ? relPath(ctx.root, before) : null;
    const groups = [];
    for (const [k, r] of ctx.list.entries()) {
      const g = relEls.map((x) => follow(r, x));
      const p = follow(r, relP);
      const b = relB ? follow(r, relB) : null;
      if (g.some((x) => !x) || !p || relB && !b) return { error: `instance ${k + 1} of ${ctx.list.length} has a different structure, so nothing was moved` };
      groups.push({ els: g, parent: p, before: b });
    }
    return { groups, across: true };
  }
  function moveEls(input, parent, before, label = "move") {
    return new Promise((done) => enqueue(() => moveNow(input, parent, before, label).finally(done)));
  }
  async function moveNow(input, parent, before, label) {
    if (!input.every((e) => e.isConnected) || !parent.isConnected || before && before.parentElement !== parent) return;
    const els = input.slice().sort(domOrder);
    if (!els.length) return;
    const plan = planMove(els, parent, before);
    if ("error" in plan) return flash(`Not moved \u2014 ${plan.error}.`), setStatus("error", `Not moved \u2014 ${plan.error}.`, "Not moved");
    blurField();
    const moves = plan.groups.map((g) => {
      const rest = kids(g.parent).filter((k) => !g.els.includes(k));
      return { targets: g.els.map(srcTarget), parent: parentTarget(g.parent), index: g.before ? rest.indexOf(g.before) : rest.length };
    });
    const url = await applyEndpoint();
    let steps = 0;
    let where = "";
    let reason = !url ? "the apply server isn't running" : moves.some((m) => !m.parent || m.targets.some((t) => !t)) ? "the element is inside a shadow root" : "";
    if (!reason) {
      const res = await post(url.replace(/\/apply$/, "/move"), { file: location.pathname, moves });
      if (res.ok) {
        steps = res.writes ?? 1;
        where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
      } else reason = res.reason ?? "unknown error";
    }
    const places = plan.groups.flatMap((g) => g.els.map((e) => ({ e, parent: e.parentNode, next: e.nextSibling })));
    const doMove = () => {
      for (const g of plan.groups) for (const e of g.els) g.parent.insertBefore(e, g.before && g.before.parentNode === g.parent ? g.before : null);
    };
    const undo = () => places.slice().reverse().forEach(({ e, parent: p, next }) => p.insertBefore(e, next && next.parentNode === p ? next : null));
    doMove();
    pushHistory({ label: plan.across ? `${label} (${plan.groups.length} instances)` : label, steps, undo, redo: doMove });
    ruleCache = null;
    inst = null;
    render();
    placeSel();
    if (plan.across) flashEls(plan.groups.map((g) => g.els[0]));
    const all = plan.across ? ` in all ${plan.groups.length} instances` : "";
    if (reason) {
      setStatus("preview", PREVIEW(reason), "Preview only");
      copy(els.map((e) => `${describe(e)}
Requested: move this element into ${short(parent)}${before ? `, before ${short(before)}` : ", at the end"}.`).join("\n\n"));
      flash(`Preview only \u2014 ${reason}. Moved in the page; a reference is copied for Claude. \u2318Z moves it back.`);
    } else {
      setStatus("saved", `Moved${all} \u2014 ${where} \u2713`, "Saved \u2713 moved");
      flash(`Moved${all} \u2014 ${where} \u2713 \u2014 \u2318Z to undo`);
    }
  }
  function moveStep(dir) {
    const els = multi.slice().sort(domOrder);
    const p = els[0]?.parentElement;
    if (!p || els.some((e) => e.parentElement !== p)) return flash("Moving needs elements with the same parent.");
    const ks = kids(p);
    if (dir < 0) {
      const prev = ks.slice(0, ks.indexOf(els[0])).reverse().find((k) => !els.includes(k));
      if (!prev) return flash("Already first in its parent.");
      return void moveEls(els, p, prev);
    }
    const after = ks.slice(ks.indexOf(els[els.length - 1]) + 1).find((k) => !els.includes(k));
    if (!after) return flash("Already last in its parent.");
    const next = ks.slice(ks.indexOf(after) + 1).find((k) => !els.includes(k)) ?? null;
    void moveEls(els, p, next);
  }
  function moveOut() {
    const els = multi.slice().sort(domOrder);
    const p = els[0]?.parentElement;
    const gp = p?.parentElement;
    if (!p || !gp || p === document.body || els.some((e) => e.parentElement !== p)) return flash("Nothing to move out of.");
    const ks = kids(gp);
    void moveEls(els, gp, ks[ks.indexOf(p) + 1] ?? null, "move out");
  }
  function duplicateSelection() {
    return new Promise((done) => enqueue(() => duplicateNow().finally(done)));
  }
  async function duplicateNow() {
    let els = multi.slice().sort(domOrder);
    if (!els.length) return;
    const across = acrossInstances(els);
    if (across && "error" in across) return flash(`Main component: ${across.error}.`), setStatus("error", `Not duplicated \u2014 ${across.error}.`, "Not duplicated");
    const primary = selected;
    if (across) els = across.groups.flat().sort(domOrder);
    blurField();
    const url = await applyEndpoint();
    const targets = els.map(srcTarget);
    let steps = 0;
    let where = "";
    let reason = !url ? "the apply server isn't running" : targets.some((t) => !t) ? "the element is inside a shadow root" : "";
    if (!reason) {
      const res = await post(url.replace(/\/apply$/, "/duplicate"), { file: location.pathname, targets });
      if (res.ok) {
        steps = res.writes ?? 1;
        where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
      } else reason = res.reason ?? "unknown error";
    }
    const clones = els.map((e) => {
      const c = e.cloneNode(true);
      c.removeAttribute("id");
      return { e, c };
    });
    const add = () => clones.forEach(({ e, c }) => e.after(c));
    const remove = () => clones.forEach(({ c }) => c.remove());
    add();
    pushHistory({ label: "duplicate", steps, undo: remove, redo: add });
    const mine = clones.find((x) => x.e === primary)?.c ?? clones[0].c;
    select(mine);
    if (across) flashEls(clones.map((x) => x.c));
    if (reason) {
      setStatus("preview", PREVIEW(reason), "Preview only");
      copy(els.map((e) => `${describe(e)}
Requested: duplicate this element right after itself.`).join("\n\n"));
    } else setStatus("saved", `Duplicated${across ? ` in all ${across.list.length} instances` : ""} \u2014 ${where} \u2713`, "Saved \u2713 duplicated");
  }
  var press = null;
  var drag = null;
  var eatClick = false;
  var dragCancelled = false;
  function onPagePress(e) {
    if (e.button !== 0 || e.shiftKey || !selected) return;
    const t = deepElementFromPoint(e.clientX, e.clientY);
    if (!t || !multi.some((m) => m === t || m.contains(t))) return;
    press = { x: e.clientX, y: e.clientY, els: multi.slice().sort(domOrder) };
  }
  function onDragMove(e) {
    if (!press) return;
    if (!drag) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) return;
      drag = { els: press.els, drop: null };
      hideHover();
      document.documentElement.classList.add("ep-dragging");
    }
    e.stopImmediatePropagation();
    drag.drop = dropAt(e.clientX, e.clientY, drag.els);
  }
  var isRow = (p) => {
    const cs = getComputedStyle(p);
    return /flex/.test(cs.display) && cs.flexDirection.startsWith("row") || /grid/.test(cs.display);
  };
  var LEAF = /^(INPUT|IMG|BUTTON|SELECT|TEXTAREA|BR|HR|SVG|VIDEO|CANVAS|IFRAME|OPTION|PICTURE)$/;
  function dropAt(x, y, els) {
    const hit = document.elementsFromPoint(x, y).find((h) => !isOwn(h) && !els.some((d) => d === h || d.contains(h)));
    hideDrop();
    if (!hit || hit === document.documentElement) return null;
    const into = (c) => {
      const rest = kids(c).filter((k) => !els.includes(k));
      const row3 = isRow(c);
      const before2 = rest.find((k) => {
        const r2 = k.getBoundingClientRect();
        return row3 ? x < r2.left + r2.width / 2 && y < r2.bottom : y < r2.top + r2.height / 2;
      }) ?? null;
      const cr = c.getBoundingClientRect();
      Object.assign(dropBox.style, { display: "block", top: `${cr.top}px`, left: `${cr.left}px`, width: `${cr.width}px`, height: `${cr.height}px` });
      const ref = before2 ?? rest[rest.length - 1];
      if (ref) line(ref.getBoundingClientRect(), row3, !before2);
      return { parent: c, before: before2 };
    };
    const container = (c) => !LEAF.test(c.tagName) && (kids(c).some((k) => !els.includes(k)) || /flex|grid/.test(getComputedStyle(c).display));
    if (hit === document.body) return into(document.body);
    const p = hit.parentElement;
    if (!p || p === document.documentElement) return null;
    const r = hit.getBoundingClientRect();
    const row2 = isRow(p);
    const pos = row2 ? (x - r.left) / (r.width || 1) : (y - r.top) / (r.height || 1);
    if (container(hit) && pos > 0.25 && pos < 0.75) return into(hit);
    const after = pos >= 0.5;
    const ks = kids(p);
    const before = after ? ks.slice(ks.indexOf(hit) + 1).find((k) => !els.includes(k)) ?? null : hit;
    line(r, row2, after);
    return { parent: p, before };
  }
  function line(r, row2, after) {
    const s = dropLine.style;
    s.display = "block";
    if (row2) Object.assign(s, { left: `${(after ? r.right : r.left) - 1}px`, top: `${r.top}px`, width: "2px", height: `${r.height}px` });
    else Object.assign(s, { left: `${r.left}px`, top: `${(after ? r.bottom : r.top) - 1}px`, width: `${r.width}px`, height: "2px" });
  }
  function hideDrop() {
    dropLine.style.display = dropBox.style.display = "none";
  }
  function cancelDrag() {
    drag = null;
    press = null;
    dragCancelled = true;
    hideDrop();
    document.documentElement.classList.remove("ep-dragging");
    flash("Move cancelled.");
  }
  function endDrag(e) {
    const d = drag;
    const wasCancelled = dragCancelled;
    drag = null;
    press = null;
    dragCancelled = false;
    hideDrop();
    document.documentElement.classList.remove("ep-dragging");
    if (!d && !wasCancelled) return;
    eatClick = true;
    setTimeout(() => eatClick = false, 0);
    if (d?.drop && e) void moveEls(d.els, d.drop.parent, d.drop.before, "drag");
  }
  var links = {};
  var compUi = { open: store.get("comps") !== "closed", q: "", variant: {}, busy: "", detail: "", lib: "" };
  var thumbs = /* @__PURE__ */ new Map();
  var isFigmaLib = (l) => l.source === "figma" || l.source === "claude-mcp" && !!l.fileKey;
  var allComps = () => libs.flatMap((lib) => lib.components.map((c, i) => ({ lib, c, id: `${lib.id}:${i}` })));
  var compById = (id) => allComps().find((x) => x.id === id) ?? null;
  var compNode = (x) => compUi.variant[x.id] || x.c.nodeId || "";
  var variantLabel = (name) => name.split(",").map((p) => p.split("=").pop().trim()).join(", ");
  var compName = (x) => {
    const v = x.c.variants?.find((v2) => v2.nodeId === compUi.variant[x.id]);
    return v ? `${x.c.name} / ${variantLabel(v.name)}` : x.c.name;
  };
  function words(s) {
    return s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^\d+$/.test(w)).map((w) => ALIAS[w] ?? (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  }
  var ALIAS = { btn: "button", img: "image", pic: "image", nav: "navigation", navbar: "navigation", dropdown: "select", modal: "dialog", txt: "text", textfield: "input", field: "input", ico: "icon", li: "item" };
  var TAG_WORDS = {
    button: ["button"],
    a: ["link", "button"],
    input: ["input", "checkbox", "radio", "toggle"],
    select: ["select"],
    textarea: ["input", "textarea"],
    img: ["image", "avatar"],
    svg: ["icon"],
    li: ["item", "list"],
    ul: ["list"],
    ol: ["list"],
    nav: ["navigation", "tab"],
    header: ["header"],
    footer: ["footer"],
    dialog: ["dialog"],
    label: ["label"],
    table: ["table"],
    form: ["form"],
    h1: ["heading", "title"],
    h2: ["heading", "title"],
    h3: ["heading", "title"],
    h4: ["heading", "title"],
    p: ["text", "paragraph"],
    hr: ["divider"],
    progress: ["progress"]
  };
  function suggestComponents(n, all) {
    const w = /* @__PURE__ */ new Map();
    const add = (list, weight) => list.forEach((x) => w.set(x, Math.max(w.get(x) ?? 0, weight)));
    add(TAG_WORDS[n.tagName.toLowerCase()] ?? [], 6);
    const role = n.getAttribute("role");
    if (role) add(words(role), 6);
    if (n instanceof HTMLInputElement) add(words(n.type), 7);
    add(words(n.getAttribute("data-component") ?? ""), 9);
    add(Array.from(n.classList).filter((c) => !isModifier(c)).flatMap(words), 5);
    const ctx = compCtx(n);
    if (ctx?.root === n) add(owners(n).filter((o) => !o.library).slice(0, 1).flatMap((o) => words(o.name)), 8);
    let depth = 0;
    for (let p = n.parentElement; p && p !== document.body && depth < 6; p = p.parentElement, depth++) {
      const dc = p.getAttribute("data-component");
      add(words(dc ?? ""), 4 - depth * 0.4);
      add(Array.from(p.classList).filter((c) => !isModifier(c)).flatMap(words), 2.5 - depth * 0.4);
    }
    const scored = all.map((x) => {
      const cw = words(x.c.name);
      let s = 0;
      for (const word of new Set(cw)) s += w.get(word) ?? 0;
      return { x, s: s ? s + 1 / cw.length : 0 };
    });
    return scored.filter((r) => r.s > 0).sort((a, b) => b.s - a.s).map((r) => r.x);
  }
  function linkKey(n) {
    const sel = (e) => `${e.tagName.toLowerCase()}${Array.from(e.classList).filter((c) => !isModifier(c)).map((c) => `.${c}`).join("")}`;
    const ctx = compCtx(n);
    const root = ctx?.root ?? n;
    const dc = root.getAttribute("data-component");
    const base = dc ? `[data-component="${dc}"]` : sel(root);
    return root === n ? base : `${base} ${sel(n)}`;
  }
  var linkOf = (n) => links[linkKey(n)] ?? null;
  var linkedTo = (l, x) => !!l && l.lib === x.lib.id && (l.nodeId === x.c.nodeId || !!x.c.variants?.some((v) => v.nodeId === l.nodeId));
  function wantThumbs(items) {
    const byLib = /* @__PURE__ */ new Map();
    for (const x of items) {
      const node = compNode(x);
      const k = `${x.lib.id}:${node}`;
      if (!node || !isFigmaLib(x.lib) || thumbs.has(k)) continue;
      thumbs.set(k, "");
      byLib.set(x.lib.id, [...byLib.get(x.lib.id) ?? [], node]);
    }
    for (const [id, all] of byLib) {
      void (async () => {
        const base = await libBase();
        for (let i = 0; i < all.length; i += 40) {
          const nodes = all.slice(i, i + 40);
          const res = base ? await post(`${base}/library/thumbs`, { id, nodes }) : null;
          for (const node of nodes) {
            const p = res?.thumbs?.[node];
            thumbs.set(`${id}:${node}`, p && base ? new URL(p, new URL(base, location.href)).href : "x");
          }
          queueRender();
        }
      })();
    }
  }
  function compRow(x, n, link) {
    const node = compNode(x);
    const t = thumbs.get(`${x.lib.id}:${node}`);
    const img = t && t !== "x" ? `<img src="${esc(t)}" alt="">` : t === "" ? '<i class="ep-spin"></i>' : I.src_figma;
    const on = linkedTo(link, x);
    const vs = (x.c.variants ?? []).filter((v) => v.nodeId && v.name);
    const variant = vs.length ? `<div class="ep-f ep-dd ep-cv" title="Variant"><select data-sel="cv" data-cid="${esc(x.id)}" data-key="cv-${esc(x.id)}"><option value="">${esc(`${vs.length} variants`)}</option>${vs.map((v) => `<option value="${esc(v.nodeId)}"${compUi.variant[x.id] === v.nodeId ? " selected" : ""}>${esc(v.name.split(",").map((p) => p.replace("=", ": ").trim()).join(" \xB7 "))}</option>`).join("")}</select></div>` : "";
    const busy = compUi.busy === x.id;
    const btn = (a, icon, title, cls = "") => `<button type="button" class="ep-ib${cls}" data-action="${a}" data-cid="${esc(x.id)}" title="${esc(title)}">${icon}</button>`;
    const figma = isFigmaLib(x.lib) && !!node;
    const btns = (n && figma ? btn(on ? "comp-unlink" : "comp-link", I.link, on ? `Linked: ${link.name} \u2014 click to unlink` : `Link this element to ${compName(x)}`, on ? " on" : "") : "") + (n && figma ? btn("comp-apply", busy ? '<i class="ep-spin"></i>' : I.apply, `Apply ${compName(x)}\u2019s fill, stroke, radius, auto layout, shadow and text (one undo step)`) : "") + btn("comp-copy", I.copyI, `Copy ${compName(x)} for Claude${n ? " with this element" : ""}`);
    return `<div class="ep-comp${on ? " on" : ""}" data-cid="${esc(x.id)}"><span class="ep-thumb">${img}</span><div class="ep-libt"><b title="${esc(x.c.description ?? x.c.name)}">${esc(x.c.name)}</b><span>${esc(x.lib.name)}</span>${variant}</div><div class="ep-cbtns">${btns}</div></div>`;
  }
  function compSec(n) {
    if (libsState === "idle") void loadLibs();
    const all = allComps();
    const count = all.length ? `<em class="ep-count">${all.length}</em>` : "";
    const browse = `<button type="button" class="ep-btn ep-browse" data-action="comp-browse" title="Open the components browser: every Figma component, drag one onto the page (Alt+Shift+C)">${I.comps}<span>Browse</span>${count}</button>`;
    const headOf = (label) => `<div class="ep-sh"><span>${label}</span>${browse}</div>`;
    if (!all.length) {
      const msg = libsState === "loading" ? "Loading\u2026" : "No components yet";
      return `<section class="ep-sec ep-comps" data-sec="comps">${headOf("Components")}<div class="ep-note">${msg}</div></section>`;
    }
    if (!n) return `<section class="ep-sec ep-comps" data-sec="comps">${headOf("Components")}</section>`;
    const link = linkOf(n);
    const linked = all.filter((x) => linkedTo(link, x));
    const top = [...linked, ...suggestComponents(n, all).filter((x) => !linked.includes(x))].slice(0, 3);
    wantThumbs(top);
    const rows = top.length ? `<div class="ep-cgh">${linked.length ? "Linked & suggested" : "Suggested"}</div><div class="ep-clist">${top.map((x) => compRow(x, n, link)).join("")}</div>` : `<div class="ep-note">No match</div>`;
    return `<section class="ep-sec ep-comps" data-sec="comps">${headOf("Components")}${rows}</section>`;
  }
  var thumbOf = (x) => {
    const t = thumbs.get(`${x.lib.id}:${compNode(x)}`);
    return t && t !== "x" ? `<img src="${esc(t)}" alt="" draggable="false">` : t === "" ? '<i class="ep-spin"></i>' : I.src_figma;
  };
  function browserPanel(n) {
    if (libsState === "idle") void loadLibs();
    const all = allComps();
    const sel = n ? `<div class="ep-target" title="${esc(path(n))}">${I.edit}<span>Applies to <b>${esc(short(n))}</b></span><button type="button" class="ep-lnk" data-action="comp-design" title="Back to the design panel for this element (Alt+Shift+E)">Design</button></div>` : `<div class="ep-target ep-none">${I.edit}<span>Select an element</span></div>`;
    const head2 = `<header><div class="ep-title ep-inst">${I.comps}<b>Components</b>${ib("exit", I.x, "Close the components browser (Esc)")}</div>${sel}</header>`;
    if (!all.length) {
      const msg = libsState === "loading" ? "Loading\u2026" : "No components yet";
      if (!libUi.open && libsState !== "loading") libUi.open = true;
      return `${head2}<section class="ep-sec"><div class="ep-note">${msg}</div>${viaClaude()}</section>${libSec()}`;
    }
    const x = compUi.detail ? compById(compUi.detail) : null;
    if (x) return head2 + compDetail(x, n);
    const libsWith = libs.filter((l) => l.components.length);
    const q = words(compUi.q);
    const list = all.filter((c) => (!compUi.lib || c.lib.id === compUi.lib) && (!q.length || q.every((w) => words(`${c.c.name} ${c.c.description ?? ""} ${(c.c.variants ?? []).map((v) => v.name).join(" ")}`).join(" ").includes(w))));
    const shown = list.slice(0, 120);
    const filter = libsWith.length > 1 ? `<div class="ep-f ep-dd ep-clib" title="Library"><select data-sel="clib" data-key="clib"><option value="">All libraries</option>${libsWith.map((l) => `<option value="${esc(l.id)}"${compUi.lib === l.id ? " selected" : ""}>${esc(l.name)}</option>`).join("")}</select></div>` : "";
    const search = `<div class="ep-bsearch"><div class="ep-f ep-csearch"><span class="ep-ic">${I.search}</span><input data-lib="cq" data-key="comp-q" placeholder="Search ${all.length} components" value="${esc(compUi.q)}" spellcheck="false" autocomplete="off"></div>${filter}</div>`;
    const cards = shown.map((c) => {
      const vs = (c.c.variants ?? []).filter((v) => v.nodeId).length;
      return `<button type="button" class="ep-card" data-action="comp-open" data-cid="${esc(c.id)}" title="${esc(`${c.c.name} \u2014 click for details, drag onto the page to place it`)}"><span class="ep-cthumb">${thumbOf(c)}</span><b>${esc(c.c.name)}</b><span class="ep-cmeta"><em>${esc(c.lib.name)}</em>${vs ? `<i>${vs} variants</i>` : ""}${c.lib.source === "claude-mcp" ? '<i class="ep-via">via Claude</i>' : ""}</span></button>`;
    }).join("");
    const none = !list.length ? `<div class="ep-note">No component matches \u201C${esc(compUi.q)}\u201D.</div>` : "";
    const more = list.length > shown.length ? `<div class="ep-note">${list.length - shown.length} more \u2014 search to narrow down.</div>` : "";
    return `${head2}<section class="ep-sec ep-browser">${search}<div class="ep-grid">${cards}</div>${none}${more}${viaClaude()}</section>${libSec()}`;
  }
  function compDetail(x, n) {
    const vs = (x.c.variants ?? []).filter((v) => v.nodeId);
    wantThumbs([x]);
    const node = compNode(x);
    const link = n ? linkOf(n) : null;
    const on = linkedTo(link, x);
    const chips = vs.length ? `<div class="ep-chips ep-vchips">${vs.map((v) => `<button type="button" class="ep-vchip${(compUi.variant[x.id] || "") === v.nodeId ? " on" : ""}" data-action="comp-variant" data-cid="${esc(x.id)}" data-v="${esc(v.nodeId)}" title="${esc(v.name)}">${esc(variantLabel(v.name))}</button>`).join("")}</div>` : "";
    const btn = (a, icon, label, title, enabled = true, cls = "") => `<button type="button" class="ep-btn${cls}" data-action="${a}" data-cid="${esc(x.id)}" title="${esc(title)}"${enabled ? "" : " disabled"}>${icon}<span>${label}</span></button>`;
    const figma = isFigmaLib(x.lib) && !!node;
    const busy = compUi.busy === x.id;
    return `<section class="ep-sec ep-detail"><button type="button" class="ep-lnk ep-backb" data-action="comp-back" title="Back to all components">${I.back}<span>All components</span></button><div class="ep-big ep-card" data-cid="${esc(x.id)}" title="Drag onto the page to place it">${thumbOf(x)}</div><div class="ep-dname"><b>${esc(compName(x))}</b><em>${esc(x.lib.name)}</em></div>` + (x.c.description ? `<div class="ep-note ep-wrap">${esc(x.c.description)}</div>` : "") + chips + `<div class="ep-actions">` + btn("comp-apply", busy ? '<i class="ep-spin"></i>' : I.apply, "Apply style to selection", n ? `Give ${n ? short(n) : "the selection"} this component\u2019s fill, stroke, radius, auto layout, shadow and text \u2014 one undo step` : "Select an element on the page first", !!n && figma) + btn(on ? "comp-unlink" : "comp-link", I.link, on ? "Unlink from selection" : "Link to selection", n ? "Remember that the selected element is this component (.element-picker/component-map.json)" : "Select an element on the page first", !!n && figma, on ? " on" : "") + btn("comp-insert", I.plus, "Place after selection", n ? "Put this component into the page right after the selected element, as HTML and CSS in your file" : "Select an element first, or drag the preview onto the page", !!n && figma) + btn("comp-copy", I.copyI, "Copy for Claude", `Copy the Figma file key, node id and link${n ? " with the selected element" : ""}, to paste into the chat`) + btn("comp-figma", I.ext, "Open in Figma", "Open this component in Figma (new tab)", !!x.lib.fileKey) + `</div></section>`;
  }
  function insertComponent(x, parent, before) {
    return new Promise((done) => enqueue(() => insertNow(x, parent, before).finally(done)));
  }
  async function insertNow(x, parent, before) {
    const name = compName(x);
    const refuse = (why) => {
      flash(`Not placed \u2014 ${why}`);
      setStatus("error", `Not placed \u2014 ${why}`, "Not placed");
    };
    const base = await libBase();
    const url = await applyEndpoint();
    if (!base || !url) return refuse("the apply server isn't running.");
    const pt = parentTarget(parent);
    if (!pt) return refuse("components can be placed in static .html pages only (that spot is inside a shadow root).");
    const html = await post(`${base}/library/component-html`, { id: x.lib.id, nodeId: compNode(x) });
    if (!html.ok || !html.tree) return refuse(`${html.reason ?? "Figma did not answer"}.`);
    const ks = kids(parent);
    const index = before && ks.includes(before) ? ks.indexOf(before) : ks.length;
    const res = await post(url.replace(/\/apply$/, "/insert"), { file: location.pathname, parent: pt, index, node: html.tree, rules: html.rules ?? [] });
    if (!res.ok) return refuse(`static .html only: ${res.reason ?? "the server refused"}.`);
    const build = (t) => {
      const e = document.createElement(t.tag);
      e.className = t.cls;
      if (t.text) e.textContent = t.text;
      for (const c of t.children ?? []) e.append(build(c));
      return e;
    };
    const made = build(html.tree);
    const css = (html.rules ?? []).map((r) => `${r.selector} { ${r.decls.map((d) => `${d.prop}: ${d.value};`).join(" ")} }`).join("\n");
    if (css) {
      const st2 = document.createElement("style");
      st2.setAttribute("data-figma-preview", made.className);
      st2.textContent = css;
      document.head.append(st2);
    }
    const put = () => parent.insertBefore(made, before && before.parentElement === parent ? before : null);
    put();
    pushHistory({ label: `place ${name}`, steps: res.writes ?? 1, undo: () => made.remove(), redo: put });
    if (mode === "edit") select(made);
    flashEls([made]);
    const where = `${(res.file ?? "").split("/").pop()}:${res.line}`;
    setStatus("saved", `Placed ${name} \u2014 ${where} \u2713`, "Saved \u2713 placed");
    flash(`Placed ${name} \u2014 saved to ${where} \u2713 \u2014 \u2318Z to undo`);
  }
  function compAction(a, el2) {
    if (!a.startsWith("comp-")) return false;
    const n = selected;
    if (a === "comp-toggle") {
      compUi.open = !compUi.open;
      store.set("comps", compUi.open ? "open" : "closed");
      render();
      return true;
    }
    if (a === "comp-browse") {
      setMode("components");
      return true;
    }
    if (a === "comp-design") {
      setMode("edit");
      return true;
    }
    if (a === "comp-claude") {
      void copyClaudePrompt();
      return true;
    }
    if (a === "comp-back") {
      compUi.detail = "";
      render();
      return true;
    }
    const x = compById(el2.dataset.cid ?? "");
    if (!x) return true;
    const node = compNode(x);
    const name = compName(x);
    switch (a) {
      case "comp-open":
        compUi.detail = x.id;
        render();
        return true;
      case "comp-variant":
        compUi.variant[x.id] = el2.dataset.v ?? "";
        render();
        return true;
      case "comp-figma": {
        const fileKey = x.lib.fileKey ?? "";
        if (!fileKey) return flash("This library has no Figma file to open."), true;
        window.open(`https://www.figma.com/design/${fileKey}/?node-id=${encodeURIComponent(node.replace(/:/g, "-"))}`, "_blank", "noopener");
        return true;
      }
      case "comp-insert": {
        if (!n || !n.parentElement) return flash("Select an element first: the component is placed right after it."), true;
        void insertComponent(x, n.parentElement, n.nextElementSibling);
        return true;
      }
      case "comp-copy": {
        const fileKey = x.lib.fileKey ?? "";
        const lines = [
          `[Figma component] ${name}`,
          `Library: ${x.lib.name}`,
          fileKey ? `File key: ${fileKey}` : "",
          node ? `Node id: ${node}` : "",
          fileKey && node ? `Link: https://www.figma.com/design/${fileKey}/?node-id=${node.replace(/:/g, "-")}` : "",
          x.c.description ? `Description: ${x.c.description}` : "",
          n ? `
Use this component for the element below (Figma MCP: get_design_context with the file key and node id).

${describe(n)}` : ""
        ];
        copy(lines.filter(Boolean).join("\n"));
        flash(`Copied ${name} for Claude${n ? " with the element" : ""} \u2014 paste it in the chat.`);
        return true;
      }
      case "comp-link":
      case "comp-unlink": {
        if (!n) return true;
        const target = linkKey(n);
        void (async () => {
          const base = await libBase();
          if (!base) return flash("Not linked \u2014 the apply server isn't running.");
          const res = await post(`${base}/library/${a === "comp-link" ? "link" : "unlink"}`, a === "comp-link" ? { target, id: x.lib.id, nodeId: node } : { target });
          if (!res.ok) return flash(`Not ${a === "comp-link" ? "linked" : "unlinked"} \u2014 ${res.reason ?? "unknown error"}.`);
          links = res.links ?? {};
          render();
          flash(a === "comp-link" ? `Linked to Figma: ${links[target]?.name ?? name} \u2014 saved in .element-picker/component-map.json` : "Unlinked.");
        })();
        return true;
      }
      case "comp-apply": {
        if (!n || compUi.busy) return true;
        compUi.busy = x.id;
        render();
        void (async () => {
          const base = await libBase();
          const res = base ? await post(`${base}/library/component-css`, { id: x.lib.id, nodeId: node }) : { ok: false, reason: "the apply server isn't running" };
          compUi.busy = "";
          if (!res.ok || !res.css || !selected) {
            render();
            return flash(`Not applied \u2014 ${res.reason ?? "unknown error"}.`);
          }
          change(selected, res.css);
          flash(`Applied ${name} from Figma \u2014 ${Object.keys(res.css).length} properties, \u2318Z to undo`);
        })();
        return true;
      }
    }
    return false;
  }
  function placePanel() {
    if (!panel?.classList.contains("on")) return;
    const vw = document.documentElement.clientWidth || innerWidth;
    const vh = innerHeight;
    const w = panel.offsetWidth;
    let x;
    let y = 8;
    if (panelPos) {
      x = Math.max(0, Math.min(panelPos.x, vw - Math.min(w, vw)));
      y = Math.max(0, Math.min(panelPos.y, vh - 48));
    } else {
      const h = panel.offsetHeight;
      const right = vw - w - 8;
      const left = 8;
      const r = selected?.isConnected ? selected.getBoundingClientRect() : null;
      const hits = (px2) => !!r && r.width > 0 && r.right > px2 && r.left < px2 + w && r.bottom > y && r.top < y + h;
      if (panelSide === "right" && hits(right) && !hits(left)) panelSide = "left";
      else if (panelSide === "left" && hits(left) && !hits(right)) panelSide = "right";
      x = panelSide === "right" ? right : left;
    }
    panel.dataset.side = panelPos ? "free" : panelSide;
    panel.style.maxHeight = !panelPos && panelSide === "left" ? "calc(100vh - 64px)" : `calc(100vh - ${y + 8}px)`;
    panel.style.left = `${Math.round(x)}px`;
    panel.style.top = `${Math.round(y)}px`;
    panel.style.right = "auto";
  }
  var placeTimer = 0;
  function placePanelSoon() {
    if (placeTimer) return;
    placeTimer = requestAnimationFrame(() => {
      placeTimer = 0;
      placePanel();
    });
  }
  function onDblClick(e) {
    if (!isOwn(e.target)) return;
    e.stopImmediatePropagation();
    const t = e.target;
    if (!t.closest(`[${ATTR}="panel"] header`) || t.closest("button, input, select")) return;
    panelPos = null;
    panelSide = "right";
    store.set("panelpos", "");
    placePanel();
    flash("Panel back in its corner \u2014 it steps aside when it would cover your selection.");
  }
  var cardPress = null;
  var cardDrag = null;
  function onUiDragMove(e) {
    if (panelDrag) {
      const dx = e.clientX - panelDrag.sx;
      const dy = e.clientY - panelDrag.sy;
      if (!panelDrag.moved && Math.hypot(dx, dy) < 4) return;
      panelDrag.moved = true;
      panel.classList.add("ep-moving");
      panel.style.left = `${Math.round(panelDrag.x + dx)}px`;
      panel.style.top = `${Math.round(Math.max(0, panelDrag.y + dy))}px`;
      panel.style.right = "auto";
      return;
    }
    if (!cardPress) return;
    if (!cardDrag) {
      if (Math.hypot(e.clientX - cardPress.x, e.clientY - cardPress.y) < 4) return;
      const x = compById(cardPress.cid);
      if (!x) return void (cardPress = null);
      cardDrag = { x, drop: null };
      hideHover();
      document.documentElement.classList.add("ep-dragging");
      ghost.innerHTML = `${thumbOf(x)}<span>${esc(compName(x))}</span>`;
      ghost.classList.add("on");
    }
    e.stopImmediatePropagation();
    ghost.style.left = `${e.clientX + 12}px`;
    ghost.style.top = `${e.clientY + 12}px`;
    const over = document.elementFromPoint(e.clientX, e.clientY);
    if (over && isOwn(over) && over !== ghost && !ghost.contains(over)) {
      hideDrop();
      cardDrag.drop = null;
    } else cardDrag.drop = dropAt(e.clientX, e.clientY, []);
  }
  function endUiDrag(e) {
    if (panelDrag) {
      const d2 = panelDrag;
      panelDrag = null;
      panel.classList.remove("ep-moving");
      if (d2.moved && e) {
        const r = panel.getBoundingClientRect();
        panelPos = { x: Math.round(r.left), y: Math.round(r.top) };
        store.set("panelpos", JSON.stringify(panelPos));
        eatClick = true;
        setTimeout(() => eatClick = false, 0);
        flash("Panel moved \u2014 it stays here. Double-click its header to put it back.");
      } else if (d2.moved) placePanel();
      return;
    }
    const d = cardDrag;
    cardPress = null;
    cardDrag = null;
    if (!d) return;
    hideDrop();
    ghost.classList.remove("on");
    document.documentElement.classList.remove("ep-dragging");
    eatClick = true;
    setTimeout(() => eatClick = false, 0);
    if (d.drop && e) void insertComponent(d.x, d.drop.parent, d.drop.before);
    else if (e) flash("Drop the component on the page, between or inside elements.");
  }
  var SHORTCUTS = [
    ["Alt+Shift+X", "Pick"],
    ["Alt+Shift+E", "Edit"],
    ["Alt+Shift+C", "Components"],
    ["Shift+click", "select more"],
    ["Shift+A", "wrap in auto layout"],
    ["Alt+\u2191\u2193\u2190\u2192", "move among siblings"],
    ["Alt+Shift+\u2191", "move out of the parent"],
    ["Drag", "move a selected element"],
    ["\u2318D", "duplicate"],
    ["Delete", "remove"],
    ["\u2318Z / \u2318\u21E7Z", "undo / redo"],
    ["Alt+Shift+H", "collapse to one button"],
    ["Esc", "deselect, then stop"]
  ];
  function showIntro(full) {
    intro.innerHTML = `<b>Point at your UI instead of describing it</b><ul><li><i class="ep-k ep-kp">${I.pick}Pick</i><span>copies a reference to any element for Claude.</span></li><li><i class="ep-k ep-ke">${I.edit}Edit</i><span>changes an element\u2019s design \u2014 saved to your code.</span></li>` + (compsOn ? `<li><i class="ep-k ep-kc">${I.comps}Components</i><span>your Figma library \u2014 drag one onto the page.</span></li>` : "") + `</ul>` + (full ? `<div class="ep-keys">${SHORTCUTS.filter(([k]) => compsOn || k !== "Alt+Shift+C").map(([k, v]) => `<kbd>${esc(k)}</kbd><span>${esc(v)}</span>`).join("")}</div>` : helpOn ? `<div class="ep-more">Shortcuts: the ? button on the widget.</div>` : "") + `<button type="button" data-ui="intro-ok" title="Hide this card">Got it</button>`;
    intro.classList.toggle("ep-full", full);
    intro.classList.add("on");
  }
  function hideIntro() {
    intro?.classList.remove("on");
  }
  function viaClaude() {
    if (!compsOn || figmaTokenSet || libsState !== "loaded") return "";
    return `<div class="ep-claude"><button type="button" class="ep-btn" data-action="comp-claude" title="Copy a prompt for Claude Code: it reads your Figma library with its Figma MCP connector and sends it here \u2014 no token needed">${I.copyI}<span>Load via Claude</span></button></div>`;
  }
  async function copyClaudePrompt() {
    const base = await libBase();
    if (!base) return flash("The apply server isn't running.");
    const endpoint = new URL(`${base}/library/import`, location.href).href;
    copy(
      `Use your Figma MCP connector to read my Figma library (ask me which file if unknown), then POST the components, color styles and text styles to ${endpoint} as JSON in the element-picker library shape \u2014 see SKILL.md "Import via MCP". Send the header Origin: ${location.origin} and content-type: application/json.`
    );
    flash("Prompt copied \u2014 paste it to Claude.");
  }

  // <stdin>
  installElementPicker(window.ElementPickerOptions || {});
})();

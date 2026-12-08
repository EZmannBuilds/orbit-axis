// Orbit Axis :: Sky Explorer — one live, zoomable, tappable sky for both
// "Your sky" and "Everyone's sky".
//
// Every position comes from /api/sky/current (Swiss Ephemeris via the engine).
// Nothing here calculates a position: longitudes are derived from the sign,
// degrees and minutes the API reports, and the only motion drawn is a 250 ms
// ease between two calculated positions. No fake orbiting.
//
// Interaction spec (docs/voice.md tone; UI review 2026-12-08):
//   - orbs are 10–18pt on a 335pt phone stage; every hit region is a constant
//     44 × 44pt on screen whatever the zoom
//   - pinch / ctrl-wheel zoom 1×–3.5× around the gesture, double-tap toggles
//     1× and 2×, pan only above 1×, so at 1× a vertical drag scrolls the page
//   - tap selects the nearest body; a genuine tie offers a chooser instead of
//     guessing
//   - refresh every 60 s while visible, paused in the background, stale after
//     5 min, and zoom, selection and the open sheet survive every update
//   - the sheet is a bottom sheet on phones (medium and large detents) and a
//     side panel on wide screens

const SIGNS = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra",
  "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];
const SIGN_GLYPHS = ["♈", "♉", "♊", "♋", "♌", "♍", "♎", "♏", "♐", "♑", "♒", "♓"];
const BODY_GLYPHS = { Sun: "☉", Moon: "☽", Mercury: "☿", Venus: "♀", Mars: "♂",
  Jupiter: "♃", Saturn: "♄", Uranus: "♅", Neptune: "♆", Pluto: "♇" };
// Nearest first: the ring order. A schematic, not distances.
const GEO_ORDER = ["Moon", "Mercury", "Venus", "Sun", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto"];
// Traditional alchemical correspondences. The seven classical bodies only:
// Uranus, Neptune and Pluto have none, and Orbit does not invent one.
export const ALCHEMY = Object.freeze({
  Sun: "Gold", Moon: "Silver", Mercury: "Quicksilver", Venus: "Copper",
  Mars: "Iron", Jupiter: "Tin", Saturn: "Lead",
});
const LUMINARIES = new Set(["Sun", "Moon"]);
const TEXT = "︎";
const GLYPH_FONT = "'Apple Symbols','Noto Sans Symbols 2','Segoe UI Symbol',serif";

const VB = 400;                 // viewBox units
const C = VB / 2;
const MIN_ZOOM = 1, MAX_ZOOM = 3.5;
const HIT_PT = 22;              // half of a 44pt target
const REFRESH_MS = 60_000, STALE_MS = 5 * 60_000, EASE_MS = 250;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (n) => Math.round(n * 100) / 100;

export function longitudeOf(p) {
  const i = SIGNS.indexOf(p?.sign);
  if (i < 0 || !Number.isFinite(p?.degrees)) return null;
  return i * 30 + p.degrees + (Number.isFinite(p.minutes) ? p.minutes / 60 : 0);
}

const ringRadius = (i) => 44 + i * 14.6;
const orbRadius = (name) => (name === "Sun" ? 9 : name === "Moon" ? 8.5 : 7);

// 0° Aries at nine o'clock, counter-clockwise: the chart convention.
function at(r, lon) {
  const t = ((180 - lon) * Math.PI) / 180;
  return [C + r * Math.cos(t), C - r * Math.sin(t)];
}

/** Shortest-path angle interpolation, so Pisces→Aries never spins backwards. */
function lerpAngle(a, b, t) {
  const d = ((b - a + 540) % 360) - 180;
  return (a + d * t + 360) % 360;
}

function dms(p) {
  return `${p.degrees}° ${String(p.minutes ?? 0).padStart(2, "0")}′`;
}

function prefersReducedMotion() {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function haptic() {
  try {
    const h = globalThis.Capacitor?.Plugins?.Haptics;
    if (h?.selectionChanged) { h.selectionStart?.(); h.selectionChanged(); h.selectionEnd?.(); return; }
    navigator.vibrate?.(8);
  } catch { /* haptics are a nicety, never a failure */ }
}

let atlasPromise = null;
function atlas() {
  atlasPromise ||= import("/symbol-atlas/index.js").catch(() => null);
  return atlasPromise;
}

function timeLabel(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/**
 * Mount an explorer into `root`.
 * @param {HTMLElement} root
 * @param {{ load: () => Promise<Array>, label?: string }} opts
 *   load: resolves to the `positions` array from /api/sky/current, fresh.
 */
export function mountSkyExplorer(root, { load, label = "The sky now" } = {}) {
  if (!root || typeof load !== "function") return null;
  const uid = `sx${Math.random().toString(36).slice(2, 8)}`;
  const state = {
    bodies: new Map(),          // name -> { p, lon, shownLon }
    view: { s: 1, x: 0, y: 0 },
    selected: null,
    calculatedAt: 0,
    lastOk: 0,
    error: false,
    visible: false,
    timer: null,
    anim: null,
    pointers: new Map(),
    gesture: null,
    lastTap: null,
    returnFocus: null,
    detent: "medium",
  };

  root.classList.add("sx");
  root.innerHTML = `
    <div class="sx__stage" id="${uid}-stage">
      <svg class="sx__svg" viewBox="0 0 ${VB} ${VB}" role="group" aria-label="${esc(label)}: a geocentric zodiac schematic, not to scale. Choose a planet to see its details." focusable="false">
        <g class="sx__signs"></g>
        <g class="sx__tracks"></g>
        <g class="sx__select" aria-hidden="true"></g>
        <g class="sx__bodies"></g>
        <circle class="sx__earth" cx="${C}" cy="${C}" r="7"/>
      </svg>
      <div class="sx__chooser" hidden></div>
    </div>
    <div class="sx__bar">
      <p class="sx__time" aria-live="polite"></p>
      <div class="sx__zoom">
        <button type="button" class="sx__btn" data-sx="out" aria-label="Zoom out">−</button>
        <button type="button" class="sx__btn" data-sx="in" aria-label="Zoom in">+</button>
        <button type="button" class="sx__btn sx__btn--text" data-sx="reset">Now</button>
      </div>
    </div>
    <p class="sx__note">Seen from Earth · a zodiac schematic, not to scale · tap a planet</p>
    <ul class="sx__list" aria-label="Planets"></ul>
    <aside class="sx-sheet" id="${uid}-sheet" role="dialog" aria-modal="false" aria-labelledby="${uid}-sheet-title" hidden data-detent="medium">
      <div class="sx-sheet__handle">
        <button type="button" class="sx-sheet__grabber" aria-label="Expand details"><span></span></button>
        <button type="button" class="sx-sheet__close" aria-label="Close">×</button>
      </div>
      <div class="sx-sheet__body"></div>
    </aside>`;

  const $ = (sel) => root.querySelector(sel);
  const svg = $(".sx__svg");
  const gSigns = $(".sx__signs"), gTracks = $(".sx__tracks"), gBodies = $(".sx__bodies"), gSelect = $(".sx__select");
  const sheet = $(".sx-sheet"), sheetBody = $(".sx-sheet__body");
  const chooser = $(".sx__chooser");

  // Static furniture: sign glyphs and the ring for each body.
  gSigns.innerHTML = SIGN_GLYPHS.map((g, i) => {
    const [x, y] = at(VB * 0.47, i * 30 + 15);
    return `<text x="${r1(x)}" y="${r1(y)}" font-family="${GLYPH_FONT}">${g}${TEXT}</text>`;
  }).join("") + Array.from({ length: 12 }, (_, i) => {
    const [x1, y1] = at(VB * 0.435, i * 30), [x2, y2] = at(VB * 0.455, i * 30);
    return `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}"/>`;
  }).join("");
  gTracks.innerHTML = GEO_ORDER.map((_, i) => `<circle cx="${C}" cy="${C}" r="${r1(ringRadius(i))}"/>`).join("");

  /* ── Geometry helpers ─────────────────────────────────────────────── */
  const unitsPerPx = () => {
    const w = svg.getBoundingClientRect().width || VB;
    return (VB / state.view.s) / w;
  };
  const hitRadius = () => HIT_PT * unitsPerPx();
  function toSvg(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    const k = (VB / state.view.s) / (rect.width || VB);
    return [state.view.x + (clientX - rect.left) * k, state.view.y + (clientY - rect.top) * k];
  }
  function bodyXY(name) {
    const b = state.bodies.get(name);
    return b ? at(ringRadius(GEO_ORDER.indexOf(name)), b.shownLon) : [C, C];
  }

  /* ── View (zoom & pan) ───────────────────────────────────────────── */
  function applyView() {
    const v = state.view, span = VB / v.s;
    v.x = clamp(v.x, 0, VB - span);
    v.y = clamp(v.y, 0, VB - span);
    svg.setAttribute("viewBox", `${r1(v.x)} ${r1(v.y)} ${r1(span)} ${r1(span)}`);
    // At 1× the page keeps vertical scrolling; zoomed in, the stage owns drags.
    svg.style.touchAction = v.s > 1.01 ? "none" : "pan-y";
    root.classList.toggle("is-zoomed", v.s > 1.01);
    drawBodies();
  }
  function zoomAround(newS, ux, uy) {
    const v = state.view, s = clamp(newS, MIN_ZOOM, MAX_ZOOM);
    // Keep the point under the gesture still.
    const fx = (ux - v.x) / (VB / v.s), fy = (uy - v.y) / (VB / v.s);
    v.s = s;
    v.x = ux - fx * (VB / s);
    v.y = uy - fy * (VB / s);
    applyView();
  }
  function resetView() { state.view = { s: 1, x: 0, y: 0 }; applyView(); }

  /* ── Drawing ─────────────────────────────────────────────────────── */
  function drawBodies() {
    const hit = hitRadius();
    const out = [];
    for (const name of GEO_ORDER) {
      const b = state.bodies.get(name);
      if (!b) continue;
      const [x, y] = bodyXY(name), r = orbRadius(name);
      const cls = `sx__body${name === "Sun" ? " sx__body--sun" : ""}${name === state.selected ? " is-selected" : ""}${b.p.retrograde ? " is-rx" : ""}`;
      const motion = LUMINARIES.has(name) ? "" : b.p.retrograde ? ", retrograde" : "";
      out.push(`<g class="${cls}" data-body="${name}" role="button" tabindex="0" aria-label="${esc(name)}, ${esc(dms(b.p))} ${esc(b.p.sign)}${motion}">
        <circle class="sx__hit" cx="${r1(x)}" cy="${r1(y)}" r="${r1(hit)}"/>
        <circle class="sx__orb" cx="${r1(x)}" cy="${r1(y)}" r="${r}"/>
        <text class="sx__glyph" x="${r1(x)}" y="${r1(y)}" font-size="${r * 1.25}" font-family="${GLYPH_FONT}">${BODY_GLYPHS[name]}${TEXT}</text>
      </g>`);
    }
    gBodies.innerHTML = out.join("");
    if (state.selected && state.bodies.has(state.selected)) {
      const [x, y] = bodyXY(state.selected);
      // 1.5pt violet ring with ~5pt clearance, constant on screen.
      const k = unitsPerPx();
      gSelect.innerHTML = `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(orbRadius(state.selected) + 5 * k)}" stroke-width="${r1(1.5 * k)}"/>`;
    } else gSelect.innerHTML = "";
  }

  function drawList() {
    $(".sx__list").innerHTML = GEO_ORDER.filter((n) => state.bodies.has(n)).map((name) => {
      const p = state.bodies.get(name).p;
      const rx = !LUMINARIES.has(name) && p.retrograde ? ' <span class="sx__rx">Retrograde</span>' : "";
      return `<li><button type="button" class="sx__row${name === state.selected ? " is-selected" : ""}" data-body="${name}" aria-pressed="${name === state.selected}">
        <span class="sx__row-glyph" aria-hidden="true">${BODY_GLYPHS[name]}${TEXT}</span>
        <span class="sx__row-name">${esc(name)}${rx}</span>
        <span class="sx__row-pos"><b>${esc(dms(p))}</b> ${esc(p.sign)}</span>
      </button></li>`;
    }).join("");
  }

  function drawTime() {
    const el = $(".sx__time");
    if (!state.calculatedAt) { el.textContent = state.error ? "The sky didn't load just now." : "Loading the sky…"; return; }
    const stale = Date.now() - state.lastOk > STALE_MS;
    el.innerHTML = `<span class="sx__live${stale ? " is-stale" : ""}" aria-hidden="true"></span>`
      + (stale ? `Last calculated ${esc(timeLabel(state.calculatedAt))} · not updating` : `Live · calculated ${esc(timeLabel(state.calculatedAt))}`);
  }

  /* ── Data ────────────────────────────────────────────────────────── */
  function ingest(positions) {
    const next = new Map();
    for (const p of positions || []) {
      if (!BODY_GLYPHS[p?.name]) continue;
      const lon = longitudeOf(p);
      if (lon == null) continue;
      const prev = state.bodies.get(p.name);
      next.set(p.name, { p, lon, fromLon: prev ? prev.shownLon : lon, shownLon: prev ? prev.shownLon : lon });
    }
    state.bodies = next;
    animateTo();
    drawList();
    if (state.selected && !sheet.hidden) fillSheet(state.selected, { keepScroll: true });
  }

  function animateTo() {
    cancelAnimationFrame(state.anim);
    if (prefersReducedMotion()) {
      for (const b of state.bodies.values()) b.shownLon = b.lon;
      drawBodies();
      return;
    }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / EASE_MS), e = 1 - (1 - t) ** 3;
      for (const b of state.bodies.values()) b.shownLon = lerpAngle(b.fromLon, b.lon, e);
      drawBodies();
      if (t < 1) state.anim = requestAnimationFrame(step);
    };
    state.anim = requestAnimationFrame(step);
  }

  async function refresh() {
    try {
      const positions = await load();
      state.error = false;
      state.calculatedAt = state.lastOk = Date.now();
      ingest(positions);
      root.hidden = false;
    } catch {
      state.error = true;
      if (!state.bodies.size) root.hidden = false;
    }
    drawTime();
  }

  function schedule() {
    clearInterval(state.timer);
    state.timer = null;
    if (state.visible && document.visibilityState === "visible") {
      state.timer = setInterval(refresh, REFRESH_MS);
    }
  }
  const onVisibility = () => {
    if (document.visibilityState === "visible" && state.visible) refresh();
    schedule();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const io = typeof IntersectionObserver === "function"
    ? new IntersectionObserver(([entry]) => {
      const was = state.visible;
      state.visible = entry.isIntersecting;
      if (state.visible && !was && Date.now() - state.lastOk > REFRESH_MS) refresh();
      schedule();
    })
    : null;
  if (io) io.observe(root); else { state.visible = true; schedule(); }
  const staleTick = setInterval(drawTime, 30_000);

  /* ── Selection & sheet ───────────────────────────────────────────── */
  async function fillSheet(name, { keepScroll = false } = {}) {
    const b = state.bodies.get(name);
    if (!b) return;
    const p = b.p, slug = name.toLowerCase(), signSlug = p.sign.toLowerCase();
    const metal = ALCHEMY[name];
    const motion = LUMINARIES.has(name) ? "" : ` · ${p.retrograde ? "Retrograde" : "Direct"}`;
    const left = Number.isFinite(p.degreesLeftInSign) ? Math.max(0, Math.round(p.degreesLeftInSign)) : null;
    const nextSign = SIGNS[(SIGNS.indexOf(p.sign) + 1) % 12];
    const scroll = sheetBody.scrollTop;
    const mod = await atlas();
    const entry = mod?.atlasEntry?.("planets", slug);
    const meaning = entry?.summary || (p.role ? `${name} is read as ${p.role.toLowerCase()}.` : "");
    const more = Array.isArray(entry?.overview) ? entry.overview[0] : "";
    sheetBody.innerHTML = `
      <p class="sx-sheet__kicker">${LUMINARIES.has(name) ? "Luminary" : "Planet"}</p>
      <h2 class="sx-sheet__title" id="${uid}-sheet-title" tabindex="-1"><span class="sx-sheet__glyph" aria-hidden="true">${BODY_GLYPHS[name]}${TEXT}</span>${esc(name)}</h2>
      <p class="sx-sheet__sub">${esc(p.sign)}${motion}</p>
      <div class="sx-measure">
        <p class="sx-measure__num">${esc(dms(p))}</p>
        <p class="sx-measure__say">${left != null ? `into ${esc(p.sign)}, about ${left}° before it reaches ${esc(nextSign)}.` : `into ${esc(p.sign)}.`}${p.movement?.label ? ` ${esc(p.movement.label)}.` : ""}</p>
      </div>
      ${metal ? `<div class="sx-sheet__row"><span class="sx-sheet__label">Alchemical metal</span><span class="sx-sheet__value"><span aria-hidden="true">${BODY_GLYPHS[name]}${TEXT}</span> ${esc(metal)}</span></div>` : ""}
      ${meaning ? `<p class="sx-sheet__meaning">${esc(meaning)}</p>` : ""}
      ${more ? `<p class="sx-sheet__more">${esc(more)}</p>` : ""}
      ${p.movement?.detail && !LUMINARIES.has(name) ? `<p class="sx-sheet__more">${esc(p.movement.detail)}</p>` : ""}
      <div class="sx-sheet__links">
        <a class="sx-sheet__link" href="#symbol-atlas/planets/${esc(slug)}">Explore ${esc(name)} in Atlas</a>
        <a class="sx-sheet__link" href="#symbol-atlas/signs/${esc(signSlug)}">${esc(p.sign)} in Atlas</a>
      </div>`;
    if (keepScroll) sheetBody.scrollTop = scroll;
  }

  function select(name, { from = null } = {}) {
    if (!state.bodies.has(name)) return;
    const changed = state.selected !== name;
    state.selected = name;
    chooser.hidden = true;
    if (changed) haptic();
    // Zoomed in and the body is off the visible patch: bring it to the centre.
    if (state.view.s > 1.01) {
      const [bx, by] = bodyXY(name), span = VB / state.view.s, v = state.view;
      if (bx < v.x || bx > v.x + span || by < v.y || by > v.y + span) {
        v.x = bx - span / 2; v.y = by - span / 2;
        applyView();
      }
    }
    drawBodies();
    drawList();
    state.returnFocus = from || document.activeElement;
    fillSheet(name).then(() => {
      openSheet();
      sheet.querySelector(".sx-sheet__title")?.focus({ preventScroll: true });
    });
  }

  function openSheet() {
    sheet.hidden = false;
    setDetent(state.detent);
    root.classList.add("has-sheet");
    requestAnimationFrame(() => sheet.classList.add("is-open"));
    // On a phone the sheet rises over the lower screen: keep the chosen body
    // visible above it, so the ring and the details can be read together.
    if (getComputedStyle(sheet).position === "fixed" && state.selected) {
      const orb = gBodies.querySelector(`[data-body="${state.selected}"] .sx__orb`);
      const sheetTop = window.innerHeight - Math.min(sheet.offsetHeight || 360, 360);
      const stage = svg.getBoundingClientRect();
      const bottom = Math.min(orb?.getBoundingClientRect().bottom ?? 0, stage.bottom);
      if (bottom > sheetTop - 24 && bottom - sheetTop < window.innerHeight / 2) {
        window.scrollBy({ top: bottom - sheetTop + 48, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }
    }
  }
  function closeSheet() {
    sheet.classList.remove("is-open");
    root.classList.remove("has-sheet");
    sheet.hidden = true;
    state.selected = null;
    state.detent = "medium";
    drawBodies();
    drawList();
    const back = state.returnFocus;
    if (back && root.contains(back)) back.focus?.({ preventScroll: true });
  }
  function setDetent(d) {
    state.detent = d;
    sheet.dataset.detent = d;
    const g = sheet.querySelector(".sx-sheet__grabber");
    g.setAttribute("aria-label", d === "large" ? "Show less" : "Expand details");
    g.setAttribute("aria-expanded", String(d === "large"));
  }

  /* ── Tap resolution ──────────────────────────────────────────────── */
  function resolveTap(clientX, clientY) {
    const [ux, uy] = toSvg(clientX, clientY);
    const hit = hitRadius();
    const near = [];
    for (const name of state.bodies.keys()) {
      const [x, y] = bodyXY(name);
      const d = Math.hypot(x - ux, y - uy);
      if (d <= hit) near.push({ name, d });
    }
    near.sort((a, b) => a.d - b.d);
    if (!near.length) return;
    // A real tie (two centres within ~4pt of the same distance): ask, don't guess.
    const tie = near.filter((n) => n.d - near[0].d < 4 * unitsPerPx());
    if (tie.length > 1) {
      chooser.innerHTML = `<p>Which one?</p>` + tie.map((n) =>
        `<button type="button" data-body="${n.name}"><span aria-hidden="true">${BODY_GLYPHS[n.name]}${TEXT}</span> ${esc(n.name)}</button>`).join("");
      chooser.hidden = false;
      chooser.querySelector("button")?.focus();
      return;
    }
    select(near[0].name);
  }

  /* ── Pointer gestures ────────────────────────────────────────────── */
  svg.addEventListener("pointerdown", (e) => {
    svg.setPointerCapture?.(e.pointerId);
    state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
    if (state.pointers.size === 2) {
      const [a, b] = [...state.pointers.values()];
      state.gesture = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y), s0: state.view.s, moved: true };
    } else if (state.pointers.size === 1) {
      state.gesture = { kind: "pan", moved: false, vx: state.view.x, vy: state.view.y };
    }
  });
  svg.addEventListener("pointermove", (e) => {
    const p = state.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    const g = state.gesture;
    if (!g) return;
    if (g.kind === "pinch" && state.pointers.size === 2) {
      const [a, b] = [...state.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const [mx, my] = toSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      zoomAround(g.s0 * (d / (g.d0 || d)), mx, my);
      e.preventDefault();
    } else if (g.kind === "pan") {
      const dx = e.clientX - p.x0, dy = e.clientY - p.y0;
      if (Math.hypot(dx, dy) > 8) g.moved = true;
      if (state.view.s > 1.01 && g.moved) {
        const k = unitsPerPx();
        state.view.x = g.vx - dx * k;
        state.view.y = g.vy - dy * k;
        applyView();
      }
    }
  });
  const endPointer = (e) => {
    const p = state.pointers.get(e.pointerId);
    state.pointers.delete(e.pointerId);
    const g = state.gesture;
    if (!p || !g) return;
    if (state.pointers.size === 0) {
      if (g.kind === "pan" && !g.moved && e.type === "pointerup") {
        const now = performance.now();
        const last = state.lastTap;
        if (last && now - last.t < 300 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
          // Double tap: toggle 1× and 2× around the tap.
          state.lastTap = null;
          const [ux, uy] = toSvg(e.clientX, e.clientY);
          zoomAround(state.view.s > 1.5 ? 1 : 2, ux, uy);
        } else {
          state.lastTap = { t: now, x: e.clientX, y: e.clientY };
          resolveTap(e.clientX, e.clientY);
        }
      }
      state.gesture = null;
    } else if (g.kind === "pinch") {
      // One finger lifted: carry on as a pan from here without jumping.
      const [rest] = [...state.pointers.values()];
      rest.x0 = rest.x; rest.y0 = rest.y;
      state.gesture = { kind: "pan", moved: true, vx: state.view.x, vy: state.view.y };
    }
  };
  svg.addEventListener("pointerup", endPointer);
  svg.addEventListener("pointercancel", endPointer);
  // Trackpad pinch and ctrl/cmd-wheel zoom; a plain wheel keeps scrolling the page.
  svg.addEventListener("wheel", (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const [ux, uy] = toSvg(e.clientX, e.clientY);
    zoomAround(state.view.s * Math.exp(-e.deltaY * 0.01), ux, uy);
  }, { passive: false });

  /* ── Keyboard & buttons ──────────────────────────────────────────── */
  root.addEventListener("click", (e) => {
    const t = e.target.closest("[data-sx], [data-body], .sx-sheet__close, .sx-sheet__grabber");
    if (!t || !root.contains(t)) return;
    if (t.matches(".sx-sheet__close")) return closeSheet();
    if (t.matches(".sx-sheet__grabber")) return setDetent(state.detent === "large" ? "medium" : "large");
    if (t.dataset.sx === "in") return zoomAround(state.view.s * 1.5, state.view.x + VB / state.view.s / 2, state.view.y + VB / state.view.s / 2);
    if (t.dataset.sx === "out") return zoomAround(state.view.s / 1.5, state.view.x + VB / state.view.s / 2, state.view.y + VB / state.view.s / 2);
    if (t.dataset.sx === "reset") { resetView(); refresh(); return; }
    // Bodies in the SVG are resolved by pointer above; this branch serves the
    // list rows, the chooser, and keyboard activation.
    if (t.closest(".sx__list, .sx__chooser")) select(t.dataset.body, { from: t });
  });
  root.addEventListener("keydown", (e) => {
    const g = e.target.closest?.(".sx__body");
    if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(g.dataset.body, { from: g }); }
    if (e.key === "Escape" && !sheet.hidden) { e.stopPropagation(); closeSheet(); }
  });

  // Swipe the sheet handle: up for large, down for medium, further down to close.
  (() => {
    const handle = sheet.querySelector(".sx-sheet__handle");
    let y0 = null;
    handle.addEventListener("pointerdown", (e) => { y0 = e.clientY; handle.setPointerCapture?.(e.pointerId); });
    handle.addEventListener("pointerup", (e) => {
      if (y0 == null) return;
      const dy = e.clientY - y0; y0 = null;
      if (dy < -40) setDetent("large");
      else if (dy > 90 && state.detent === "medium") closeSheet();
      else if (dy > 40) setDetent("medium");
    });
  })();

  const onResize = () => drawBodies();
  window.addEventListener("resize", onResize);

  applyView();
  drawTime();
  refresh();

  return {
    refresh,
    select,
    close: closeSheet,
    destroy() {
      clearInterval(state.timer); clearInterval(staleTick);
      cancelAnimationFrame(state.anim);
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onResize);
      root.innerHTML = "";
      root.classList.remove("sx", "has-sheet", "is-zoomed");
    },
  };
}

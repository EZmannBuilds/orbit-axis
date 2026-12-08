// The Daily Signal: the reading for the shared sky (lib/home/signal.js).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { composeSignal, clockFromLocalIso } from "../lib/home/signal.js";
import { moonState } from "../lib/home/highlights.js";
import { auditCopy } from "../lib/orbit-x/editorial.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = readFileSync(join(ROOT, "public", "app.js"), "utf8");

const BASE = {
  local_date: "2026-12-08",
  moon: { sign: "Sagittarius", phase_name: "New Moon", waxing: false, illumination_percent: 0 },
  next_new_moon: { local_date: "2026-12-08", local_time_iso: "2026-12-08T16:51:52.000-08:00" },
  next_full_moon: { local_date: "2026-12-23", local_time_iso: "2026-12-23T17:28:15.000-08:00" },
  aspects: [
    { a: "Mercury", b: "Mars", aspect: "Square", orb: 1.0 },
    { a: "Neptune", b: "Pluto", aspect: "Sextile", orb: 0.1 },
  ],
};
const noLunation = (sky) => ({ ...sky, next_new_moon: null, next_full_moon: null });

const SKIES = {
  newMoon: BASE,
  fullMoon: { ...BASE, next_new_moon: null, next_full_moon: { local_date: "2026-12-08", local_time_iso: "2026-12-08T09:05:00.000-08:00" } },
  tense: noLunation(BASE),
  easy: noLunation({ ...BASE, aspects: [{ a: "Venus", b: "Jupiter", aspect: "Trine", orb: 0.5 }] }),
  together: noLunation({ ...BASE, aspects: [{ a: "Sun", b: "Mercury", aspect: "Conjunction", orb: 1.2 }] }),
  quiet: noLunation({ ...BASE, aspects: [] }),
};

test("a lunation exact today leads, with its local time", () => {
  const s = composeSignal(BASE);
  assert.equal(s.lead, "new_moon");
  assert.match(s.body, /turns new in Sagittarius today at 4:51 PM/);
  assert.deepEqual(s.basis[0], { label: "New Moon in Sagittarius", detail: "exact at 4:51 PM", href: "#symbol-atlas" });
  assert.equal(composeSignal(SKIES.fullMoon).lead, "full_moon");
});

test("without a lunation, the closest personal aspect leads; generational ones never do", () => {
  const s = composeSignal(SKIES.tense);
  assert.equal(s.lead, "tense");
  assert.match(s.body, /^Mercury square Mars/);
  assert.ok(!/Neptune|Pluto/.test(JSON.stringify(s)), "outer-planet pairs are not a day's news");
  assert.equal(composeSignal(SKIES.easy).lead, "easy");
  assert.match(composeSignal(SKIES.together).body, /^The Sun and Mercury/);
});

test("a quiet sky is said plainly", () => {
  const s = composeSignal(SKIES.quiet);
  assert.equal(s.headline, "A quiet sky today.");
  assert.equal(s.basis.length, 1);
});

test("the same sky gives the same signal, labelled as everyone's", () => {
  assert.deepEqual(composeSignal(BASE), composeSignal(BASE));
  assert.equal(composeSignal(BASE).scope, "everyone");
  assert.equal(composeSignal(BASE).label, "The Daily Signal");
});

test("no sky, no signal", () => {
  assert.equal(composeSignal(null), null);
  assert.equal(composeSignal({ moon: {} }), null);
});

test("every variant passes the editorial audit and the voice rules", () => {
  const dates = ["2026-12-08", "2026-12-09", "2026-12-10", "2027-01-01", "2027-03-14"];
  for (const [name, sky] of Object.entries(SKIES)) {
    for (const local_date of dates) {
      const s = composeSignal({ ...sky, local_date });
      assert.deepEqual(auditCopy(s), [], `${name} ${local_date} fails the audit`);
      const text = [s.headline, s.body, s.reflection].join(" ");
      assert.ok(!text.includes("—"), `${name}: no em dashes in user-facing copy`);
      assert.ok(!/\byou will\b|\bwill (happen|bring)\b|destiny|awaits/i.test(text), `${name}: no prediction`);
    }
  }
});

test("the event clock is read off the engine's local time", () => {
  assert.equal(clockFromLocalIso("2026-12-08T16:51:52.000-08:00"), "4:51 PM");
  assert.equal(clockFromLocalIso("2026-12-08T00:05:00.000+01:00"), "12:05 AM");
  assert.equal(clockFromLocalIso(null), null);
});

test("on a lunation day the Moon's meaning names the event, not a direction", () => {
  const m = moonState(BASE);
  assert.equal(m.nextEvent.days, 0);
  assert.equal(m.nextEvent.time_iso, BASE.next_new_moon.local_time_iso);
  assert.match(m.meaning, /next begins today/);
  assert.ok(!m.meaning.includes("—"));
});

test("Today wires the server's signal and offers one call to action", () => {
  assert.match(APP, /signal: r\.signal/, "the signal comes from /api/sky/current");
  const setup = APP.slice(APP.indexOf("function axisRenderSetup"), APP.indexOf("function axisSignalHtml"));
  assert.equal((setup.match(/<button/g) || []).length, 1, "one call to action");
  assert.ok(!setup.includes("sampleReadingHtml"), "no example reading competing with the real one");
  assert.match(setup, /Everyone’s reading/, "the universal reading says it is universal");
});

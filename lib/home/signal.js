// Orbit Axis :: the Daily Signal, the reading everyone gets.
//
// Today opens on a reading. A reader with a saved chart gets their own,
// written by lib/fortune against their chart. A reader without one used to get
// a sign-up card and an example labelled "not your reading", which meant the
// first screen of the app had nothing true on it about today.
//
// This is the reading for the shared sky: the same for everyone on the same
// local day, and labelled as such. It is composed here, server-side, from the
// engine's own sky, for the same reason highlights are: one composer, and no
// way for the browser to grow a second opinion.
//
// THE RULES IT KEEPS (docs/voice.md, lib/orbit-x/editorial.js):
//   · Every line stands on a fact the engine calculated: a lunation, an aspect
//     with its orb, or the Moon's sign. The fact is returned beside the words
//     as `basis`, so the reader can see what the sentence stands on.
//   · Symbols are "associated with" or "read as". Nothing here predicts,
//     diagnoses, or advises on health, money, law or relationships.
//   · No em dashes in user-facing copy. A quiet day is said plainly.
//   · Nothing here is written by a model. Same sky in, same signal out.

import { rankSkyAspects } from "./highlights.js";

export const SIGNAL_VERSION = "signal-v1";

/** What each body is traditionally associated with, in plain words. */
const THEME = Object.freeze({
  Sun: "purpose",
  Moon: "mood",
  Mercury: "communication",
  Venus: "affection",
  Mars: "drive",
  Jupiter: "growth",
  Saturn: "limits and structure",
  Uranus: "the unexpected",
  Neptune: "imagination",
  Pluto: "what runs deep",
});

const TENSE = new Set(["Square", "Opposition"]);
const EASY = new Set(["Trine", "Sextile"]);

/** An aspect counts as today's lead only when it is close to exact. */
const LEAD_ORB = 3;

const ELEMENT_OF = Object.freeze({
  Aries: "Fire", Leo: "Fire", Sagittarius: "Fire",
  Taurus: "Earth", Virgo: "Earth", Capricorn: "Earth",
  Gemini: "Air", Libra: "Air", Aquarius: "Air",
  Cancer: "Water", Scorpio: "Water", Pisces: "Water",
});

/* ── The copy ──────────────────────────────────────────────────────────────
   Small banks, chosen by the local date so the same day reads the same on
   every reload and the next day does not repeat it. Each line has been run
   through auditCopy() in test/daily-signal.test.js. */

const LEANS = Object.freeze({
  new_moon: [
    "Today leans toward naming one intention more than acting on many.",
    "Today leans toward choosing a direction more than finishing the last one.",
    "Today leans toward a clean start on something small.",
  ],
  full_moon: [
    "Today leans toward noticing what has grown more than starting something new.",
    "Today leans toward seeing a thing clearly, then letting it be.",
    "Today leans toward completion more than beginnings.",
  ],
  tense: [
    "Today leans toward slowing down before you answer.",
    "Today leans toward saying the plain version of what you mean.",
    "Today leans toward one thing at a time.",
  ],
  easy: [
    "Today leans toward letting the easier route be the right one.",
    "Today leans toward small things lining up without much pushing.",
    "Today leans toward picking up what is already within reach.",
  ],
  together: [
    "Today leans toward treating the two as one question.",
    "Today leans toward noticing where they overlap.",
    "Today leans toward a single focus more than a scattered one.",
  ],
  Fire: ["Today leans toward acting first and refining after."],
  Earth: ["Today leans toward the practical and the finishable."],
  Air: ["Today leans toward talking it through."],
  Water: ["Today leans toward listening past what is said."],
});

const REFLECT = Object.freeze({
  new_moon: [
    "What is one thing you would like this cycle to be about?",
    "What are you ready to begin, if you keep it small?",
  ],
  full_moon: [
    "What has become clearer over the past two weeks?",
    "What could you set down now that it has been seen?",
  ],
  tense: [
    "Where would a slower answer serve you better today?",
    "What is the plainest true thing you could say about it?",
  ],
  easy: [
    "What would be easy to begin today, if you let it?",
    "Where is something already going well that deserves more of your attention?",
  ],
  together: [
    "Where do these two parts of your day meet?",
    "What would change if you gave this one thing your whole attention?",
  ],
  Fire: ["What are you ready to try before you feel ready?"],
  Earth: ["What is one thing you could finish today?"],
  Air: ["Who would you like to hear from, and what would you ask?"],
  Water: ["What are you feeling that you have not said yet?"],
});

/** Stable index from the local date, so the day reads the same on reload. */
function pick(bank, seed) {
  if (!bank?.length) return "";
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return bank[h % bank.length];
}

/**
 * "4:51 PM" from the engine's local ISO time, read off the string itself.
 * The offset is already applied, so no timezone library and no second
 * opinion about what the local time was.
 */
export function clockFromLocalIso(iso) {
  const m = /T(\d{2}):(\d{2})/.exec(String(iso || ""));
  if (!m) return null;
  const h = Number(m[1]);
  const suffix = h >= 12 ? "PM" : "AM";
  return `${((h + 11) % 12) + 1}:${m[2]} ${suffix}`;
}

/** A lunation that is exact on the reader's local day, or null. */
function lunationToday(sky) {
  for (const [key, kind, label] of [
    ["next_new_moon", "new_moon", "New Moon"],
    ["next_full_moon", "full_moon", "Full Moon"],
  ]) {
    const ev = sky?.[key];
    if (ev?.local_date && ev.local_date === sky.local_date) {
      return { kind, label, time: clockFromLocalIso(ev.local_time_iso) };
    }
  }
  return null;
}

/** "the Sun", "the Moon", "Mercury": luminaries take the article. */
function withArticle(body, capital = false) {
  if (body !== "Sun" && body !== "Moon") return body;
  return `${capital ? "The" : "the"} ${body}`;
}

/** "waxing" / "waning", or the phase name when the direction is not stated. */
function phaseWord(sky) {
  if (sky.moon.waxing === true) return "waxing";
  if (sky.moon.waxing === false) return "waning";
  return sky.moon.phase_name || "today";
}

function aspectFact(a) {
  return {
    label: `${a.a} ${a.aspect.toLowerCase()} ${a.b}`,
    detail: Number.isFinite(a.orb) ? `${a.orb.toFixed(1)}° from exact` : "in aspect",
    href: "#transits",
  };
}

/**
 * The Daily Signal for one sky. Null when the sky has no Moon sign, because
 * then there is nothing honest to stand a reading on.
 */
export function composeSignal(sky) {
  const sign = sky?.moon?.sign;
  if (!sky || !sign) return null;
  const seed = sky.local_date || "";
  const lunation = lunationToday(sky);
  const top = rankSkyAspects(sky.aspects || [])
    .find((a) => Number.isFinite(a.orb) && a.orb <= LEAD_ORB) || null;

  let kind;
  let headline;
  let body;
  const basis = [];

  if (lunation) {
    kind = lunation.kind;
    const at = lunation.time ? ` at ${lunation.time}` : "";
    if (kind === "new_moon") {
      headline = "The beginning of another lunar cycle.";
      body = `The Moon turns new in ${sign} today${at}. A New Moon is traditionally read as a time for choosing, not finishing.`;
    } else {
      headline = "A cycle reaches its fullest point.";
      body = `The Moon is full in ${sign} today${at}. A Full Moon is traditionally read as a time of visibility, when things show what they have become.`;
    }
    basis.push({ label: `${lunation.label} in ${sign}`, detail: lunation.time ? `exact at ${lunation.time}` : "exact today", href: "#symbol-atlas" });
    if (top) basis.push(aspectFact(top));
  } else if (top) {
    const [ta, tb] = [THEME[top.a] || top.a, THEME[top.b] || top.b];
    if (TENSE.has(top.aspect)) {
      kind = "tense";
      headline = "A day with some friction in it.";
      body = `${top.a} ${top.aspect.toLowerCase()} ${top.b} is traditionally associated with tension between ${ta} and ${tb}.`;
    } else if (EASY.has(top.aspect)) {
      kind = "easy";
      headline = "A day with some ease in it.";
      body = `${top.a} ${top.aspect.toLowerCase()} ${top.b} is traditionally associated with ${ta} and ${tb} working together.`;
    } else {
      kind = "together";
      headline = "Two themes share the same ground.";
      body = `${withArticle(top.a, true)} and ${withArticle(top.b)} are together in the sky, a pairing traditionally associated with ${ta} and ${tb} moving as one.`;
    }
    basis.push(aspectFact(top));
    basis.push({ label: `Moon in ${sign}`, detail: phaseWord(sky), href: "#transits" });
  } else {
    kind = ELEMENT_OF[sign] || "Air";
    headline = "A quiet sky today.";
    body = `No close contacts stand out. The Moon in ${sign} sets the tone, a sign traditionally read through ${kind.toLowerCase()}.`;
    basis.push({ label: `Moon in ${sign}`, detail: phaseWord(sky), href: "#transits" });
  }

  return Object.freeze({
    label: "The Daily Signal",
    scope: "everyone",
    headline,
    body: `${body} ${pick(LEANS[kind], seed)}`,
    basis: basis.slice(0, 2),
    reflection: pick(REFLECT[kind], `${seed}:r`),
    lead: kind,
    local_date: sky.local_date || null,
    source_version: SIGNAL_VERSION,
  });
}

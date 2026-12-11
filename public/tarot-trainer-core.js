// Orbit Axis :: Tarot trainer, the parts with no DOM.
//
// Question building, answer masking, and progress. Kept pure so the tests can
// run it in Node against the real deck, and so the screen code only draws.
//
// Every question is built from the deck the server sent: the card's own
// approved meaning, its own artwork, its own correspondence. Nothing is
// written here except the question stems, which state no meaning of their own.

export const PROGRESS_KEY = "orbit.tarotTrainer.v2";
export const MAX_BOX = 4;
export const KNOWN_BOX = 3;
export const ROUND_SIZE = 10;
export const ROUND_SIZES = Object.freeze([5, 10, 20]);
const DAY = 24 * 60 * 60 * 1000;

/**
 * Days until a card comes back, by box. A right answer only moves a card up
 * when it was due, so reaching "Known" (box 3) takes right answers on at
 * least three separate occasions spread over about four days, not one
 * afternoon of drilling.
 */
export const INTERVAL_DAYS = Object.freeze([0, 1, 3, 7, 21]);

/** Three things a learner can know about a card, tracked apart. Forgetting a
 *  decan should not erase a meaning you clearly know. */
export const SKILLS = Object.freeze(["picture", "meaning", "sky"]);
export const SKILL_LABEL = Object.freeze({ picture: "Pictures", meaning: "Meanings", sky: "Sky links" });

export const QUESTION_KINDS = Object.freeze(["picture", "means", "meaning", "recall", "sky"]);
export const SKILL_OF_KIND = Object.freeze({ picture: "picture", means: "meaning", meaning: "meaning", recall: "meaning", sky: "sky" });

export const GROUPS = Object.freeze([
  { id: "all", label: "Whole deck" },
  { id: "major", label: "Major Arcana" },
  { id: "wands", label: "Wands" },
  { id: "cups", label: "Cups" },
  { id: "swords", label: "Swords" },
  { id: "pentacles", label: "Pentacles" },
]);

export const SUIT_ORDER = Object.freeze(["wands", "cups", "swords", "pentacles"]);
export const RANK_NAMES = Object.freeze(["Ace", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Page", "Knight", "Queen", "King"]);

export function inGroup(card, group) {
  if (!group || group === "all") return true;
  if (group === "major") return card.arcana === "major";
  return card.suit === group;
}

/** Applies to this card at all? Aces and courts carry no single sky link. */
export function skillApplies(card, skill) {
  return skill !== "sky" || Boolean(card.correspondence?.astrology);
}

/* ── progress ───────────────────────────────────────────────────────────── */

export function emptyProgress() { return { cards: {} }; }

export function parseProgress(raw) {
  try {
    const p = JSON.parse(raw);
    if (p && typeof p === "object" && p.cards && typeof p.cards === "object") return p;
  } catch { /* fall through */ }
  return emptyProgress();
}

export function recordOf(progress, slug, skill) {
  const r = progress?.cards?.[slug]?.[skill];
  return r && typeof r === "object" ? r : null;
}

export function boxOf(progress, slug, skill = "meaning") {
  const b = recordOf(progress, slug, skill)?.box;
  return Number.isInteger(b) ? Math.min(Math.max(b, 0), MAX_BOX) : 0;
}

export function isKnown(progress, slug, skill = "meaning") { return boxOf(progress, slug, skill) >= KNOWN_BOX; }

/** Seen before and due again now. New cards are not "due": they are new. */
export function isDue(progress, slug, skill, now = Date.now()) {
  const r = recordOf(progress, slug, skill);
  return Boolean(r) && !(Number(r.due) > now);
}

/**
 * Right, and due: up one box, back in INTERVAL_DAYS[box]. Right but early:
 * counted, not promoted. Wrong: down to box 1 from anywhere above it (a slip
 * on a card you knew is not starting over), and due again straight away.
 */
export function recordAnswer(progress, slug, skill, correct, now = Date.now()) {
  const prev = recordOf(progress, slug, skill);
  const box = boxOf(progress, slug, skill);
  const due = !prev || !(Number(prev.due) > now);
  let nextBox = box;
  let nextDue = prev?.due ?? now;
  if (correct) {
    if (due) { nextBox = Math.min(box + 1, MAX_BOX); nextDue = now + INTERVAL_DAYS[nextBox] * DAY; }
  } else {
    nextBox = box >= 2 ? 1 : 0;
    nextDue = now;
  }
  return {
    ...progress,
    cards: {
      ...progress.cards,
      [slug]: {
        ...(progress.cards[slug] ?? {}),
        [skill]: {
          box: nextBox,
          due: nextDue,
          right: (prev?.right ?? 0) + (correct ? 1 : 0),
          wrong: (prev?.wrong ?? 0) + (correct ? 0 : 1),
          last: now,
        },
      },
    },
  };
}

export function knownCount(progress, cards, skill = "meaning") {
  return cards.filter((c) => skillApplies(c, skill) && isKnown(progress, c.slug, skill)).length;
}

export function skillTotal(cards, skill) {
  return cards.filter((c) => skillApplies(c, skill)).length;
}

/** Cards with at least one of `skills` due for review now. */
export function dueCards(progress, cards, skills = SKILLS, now = Date.now()) {
  return cards.filter((c) => skills.some((s) => skillApplies(c, s) && isDue(progress, c.slug, s, now)));
}

/* ── choosing cards ─────────────────────────────────────────────────────── */

export function shuffle(list, rand = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Pick `n` distinct cards: due reviews first (weakest first), then cards
 * never practised, then the rest weighted toward lower boxes. Known cards
 * still come up, just less often.
 */
export function pickCards(cards, n, progress, rand = Math.random, { skills = SKILLS, now = Date.now() } = {}) {
  const applicable = (c) => skills.filter((s) => skillApplies(c, s));
  const minBox = (c) => Math.min(...applicable(c).map((s) => boxOf(progress, c.slug, s)), MAX_BOX);
  const seen = (c) => applicable(c).some((s) => recordOf(progress, c.slug, s));
  const due = shuffle(cards.filter((c) => applicable(c).some((s) => isDue(progress, c.slug, s, now))), rand)
    .sort((a, b) => minBox(a) - minBox(b));
  const dueSet = new Set(due);
  const fresh = shuffle(cards.filter((c) => !dueSet.has(c) && !seen(c)), rand);
  const out = [...due, ...fresh].slice(0, n);
  const pool = cards.filter((c) => !out.includes(c)).map((c) => ({ c, w: MAX_BOX + 1 - minBox(c) }));
  while (out.length < n && pool.length) {
    const total = pool.reduce((s, p) => s + p.w, 0);
    let r = rand() * total;
    let i = 0;
    for (; i < pool.length - 1; i++) { r -= pool[i].w; if (r < 0) break; }
    out.push(pool[i].c);
    pool.splice(i, 1);
  }
  return shuffle(out, rand);
}

/**
 * Three wrong answers that are hard to rule out: mostly the same suit (or
 * other trumps for a trump), with one from elsewhere so the suit alone never
 * narrows the answer to a guess between look-alikes.
 */
export function distractors(card, cards, n = 3, rand = Math.random, same = (a, b) => a.suit === b.suit && a.arcana === b.arcana) {
  const others = cards.filter((c) => c.slug !== card.slug);
  const near = shuffle(others.filter((c) => same(c, card)), rand);
  const far = shuffle(others.filter((c) => !same(c, card)), rand);
  return [...near.slice(0, n - 1), ...far, ...near.slice(n - 1)].slice(0, n);
}

/* ── masking a meaning so it does not give its own answer away ─────────── */

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

/**
 * Replace the card's own name inside its meaning. "The Fool is about..." and
 * "The Five is the honest weight..." would otherwise answer the question.
 */
export function maskMeaning(text, card) {
  if (!text) return "";
  let out = String(text);
  const names = [card.name];
  if (/^The /.test(card.name)) names.push(card.name.slice(4));
  const rank = RANK_NAMES.find((r) => card.name.startsWith(`${r} of`));
  if (rank) names.push(`The ${rank}`, `the ${rank}`);
  for (const n of names.sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`\\b${escapeRe(n)}\\b`, "g"), (m, offset) =>
      offset === 0 || /[.!?]\s*$/.test(out.slice(0, offset)) ? "This card" : "this card");
  }
  return out;
}

/** The opening sentence of a meaning: the deck's own one-line gist. */
export function gist(text) {
  return String(text ?? "").split(/(?<=[.!?])\s+/)[0];
}

/* ── comparing across suits ─────────────────────────────────────────────── */

/** The rank of a minor card, as its word ("Two", "Queen"). */
export function rankOf(card) {
  return card.arcana === "minor" ? RANK_NAMES.find((r) => card.name.startsWith(`${r} of`)) ?? null : null;
}

/** The same rank in all four suits, in Wands, Cups, Swords, Pentacles order. */
export function rankAcrossSuits(cards, rank) {
  return SUIT_ORDER.map((suit) => cards.find((c) => c.suit === suit && rankOf(c) === rank)).filter(Boolean);
}

/* ── questions ──────────────────────────────────────────────────────────── */

/**
 * @returns {{kind, skill, card, stem, prompt, image, choices:[{id,label}]|null, answer, reversed}}
 *   `answer` is the id of the right choice. Recall questions have no choices:
 *   the learner says whether they had it, against the approved text.
 */
export function buildQuestion(kind, card, cards, { reversals = false, rand = Math.random } = {}) {
  const skill = SKILL_OF_KIND[kind];
  if (kind === "picture") {
    const wrong = distractors(card, cards, 3, rand);
    return {
      kind, skill, card, reversed: false,
      stem: "Which card is this?",
      prompt: null,
      image: card.image,
      choices: shuffle([card, ...wrong], rand).map((c) => ({ id: c.slug, label: c.name })),
      answer: card.slug,
    };
  }

  // The card is shown; the choices are four meanings, each the opening
  // sentence of that card's own approved text, masked so no choice names
  // its card.
  if (kind === "means") {
    const reversed = reversals && Boolean(card.reversed_meaning) && rand() < 0.4;
    const field = reversed ? "reversed_meaning" : "upright_meaning";
    const wrong = distractors(card, cards.filter((c) => c[field]), 3, rand);
    return {
      kind, skill, card, reversed,
      stem: reversed ? `What does ${card.name} mean reversed?` : `What does ${card.name} mean?`,
      prompt: null,
      image: card.image,
      choices: shuffle([card, ...wrong], rand).map((c) => ({ id: c.slug, label: gist(maskMeaning(c[field], c)) })),
      answer: card.slug,
    };
  }

  if (kind === "meaning") {
    const reversed = reversals && Boolean(card.reversed_meaning) && rand() < 0.4;
    const text = reversed ? card.reversed_meaning : card.upright_meaning;
    const wrong = distractors(card, cards, 3, rand);
    return {
      kind, skill, card, reversed,
      stem: reversed ? "Which card, reversed, reads like this?" : "Which card reads like this?",
      prompt: maskMeaning(text, card),
      image: null,
      // Answers are the cards themselves, picture and name.
      choices: shuffle([card, ...wrong], rand).map((c) => ({ id: c.slug, label: c.name, image: c.image ?? null })),
      answer: card.slug,
    };
  }

  if (kind === "recall") {
    const reversed = reversals && Boolean(card.reversed_meaning) && rand() < 0.4;
    return {
      kind, skill, card, reversed,
      stem: reversed ? `What does ${card.name} mean reversed?` : `What does ${card.name} mean?`,
      prompt: null,
      image: card.image,
      choices: null,
      answer: "yes",
    };
  }

  if (kind === "sky") {
    const label = card.correspondence?.astrology;
    if (!label) return null;
    const withSky = cards.filter((c) => c.correspondence?.astrology);
    // Two directions: card → sky, and sky → card.
    if (rand() < 0.5) {
      const sameKind = (a, b) => a.arcana === b.arcana;
      const wrongLabels = [...new Set(
        distractors(card, withSky, withSky.length, rand, sameKind)
          .map((c) => c.correspondence.astrology)
          .filter((l) => l !== label),
      )].slice(0, 3);
      if (wrongLabels.length < 3) return null;
      return {
        kind, skill, card, reversed: false,
        stem: `In the Golden Dawn tradition, what is ${card.name} attached to?`,
        prompt: null,
        image: card.image,
        choices: shuffle([label, ...wrongLabels], rand).map((l) => ({ id: l, label: l })),
        answer: label,
      };
    }
    const wrong = distractors(card, withSky, withSky.length, rand)
      .filter((c) => c.correspondence.astrology !== label).slice(0, 3);
    if (wrong.length < 3) return null;
    return {
      kind, skill, card, reversed: false,
      stem: `Which card is attached to ${label}?`,
      prompt: null,
      image: null,
      choices: shuffle([card, ...wrong], rand).map((c) => ({ id: c.slug, label: c.name })),
      answer: card.slug,
    };
  }
  return null;
}

/**
 * A round from the chosen group. For each card the question kind is the one
 * whose skill most needs work (due first, then lowest box), among the kinds
 * the learner turned on and that apply to the card. A kind that cannot be
 * asked of a card (an ace has no sky link) is never chosen for it.
 *
 * `size: "due"` makes the round exactly the cards due now (or ROUND_SIZE when
 * nothing is due).
 */
export function buildRound(cards, {
  group = "all", kinds = QUESTION_KINDS, reversals = false, progress = emptyProgress(),
  size = ROUND_SIZE, rand = Math.random, now = Date.now(),
} = {}) {
  const pool = cards.filter((c) => inGroup(c, group));
  const order = kinds.length ? kinds : QUESTION_KINDS;
  const skills = [...new Set(order.map((k) => SKILL_OF_KIND[k]))];
  const dueN = dueCards(progress, pool, skills, now).length;
  const n = size === "due" ? (dueN || ROUND_SIZE) : Number(size) || ROUND_SIZE;
  const chosen = pickCards(pool, Math.min(n, pool.length), progress, rand, { skills, now });

  const questions = [];
  chosen.forEach((card, i) => {
    const usable = order.filter((k) => skillApplies(card, SKILL_OF_KIND[k]));
    let ranked;
    if (!usable.some((k) => recordOf(progress, card.slug, SKILL_OF_KIND[k]))) {
      // A card never practised: rotate kinds so a fresh round still mixes them.
      ranked = usable.length ? [...usable.slice(i % usable.length), ...usable.slice(0, i % usable.length)] : [];
    } else {
      ranked = shuffle(usable, rand).sort((a, b) => {
        const da = isDue(progress, card.slug, SKILL_OF_KIND[a], now) ? 0 : 1;
        const db = isDue(progress, card.slug, SKILL_OF_KIND[b], now) ? 0 : 1;
        return da - db || boxOf(progress, card.slug, SKILL_OF_KIND[a]) - boxOf(progress, card.slug, SKILL_OF_KIND[b]);
      });
    }
    for (const k of [...ranked, "picture"]) {
      // Distractors come from the whole deck, so a small group (Major Arcana
      // alone has 22) still offers real choices.
      const q = buildQuestion(k, card, cards, { reversals, rand });
      if (q) { questions.push(q); break; }
    }
  });
  return questions;
}

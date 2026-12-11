// The Tarot trainer: GET /api/tarot/deck and the question engine, run against
// the real deck rather than a fixture, so a deck edit that breaks a question
// (a meaning that names its own card, two cards sharing a sky link) fails here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { handleTarotRoute } from "../lib/tarot/api.js";
import { DRAFT_CARDS } from "../lib/tarot/draft-deck.js";
import {
  buildQuestion, buildRound, maskMeaning, recordAnswer, emptyProgress, parseProgress,
  boxOf, isKnown, isDue, pickCards, dueCards, rankAcrossSuits, RANK_NAMES, GROUPS, inGroup,
  KNOWN_BOX, MAX_BOX, INTERVAL_DAYS,
} from "../public/tarot-trainer-core.js";

const DAY = 24 * 60 * 60 * 1000;

async function deck() {
  const res = await handleTarotRoute("GET", "/api/tarot/deck", new URLSearchParams(), {}, {});
  assert.equal(res.status, 200);
  return res.body;
}

function seeded(seed = 1) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

test("the deck route serves all 78 cards with both meanings and no provenance", async () => {
  const body = await deck();
  assert.equal(body.ok, true);
  assert.equal(body.cards.length, 78);
  for (const c of body.cards) {
    assert.ok(c.upright_meaning && c.reversed_meaning, c.slug);
    assert.ok(c.upright_prompt && c.reversed_prompt, c.slug);
    assert.ok(c.image?.url?.startsWith("/images/tarot/cards/"), c.slug);
    assert.equal(c.provenance, undefined, "provenance stays on the server");
    assert.ok(c.correspondence, `${c.slug} has correspondences`);
  }
});

test("the deck route refuses when the deck is not shippable", async () => {
  const res = await handleTarotRoute("GET", "/api/tarot/deck", new URLSearchParams(), {}, { deck: DRAFT_CARDS.slice(0, 9) });
  assert.notEqual(res.status, 200);
  assert.equal(res.body.ok, false);
});

test("a masked meaning never names its own card", async () => {
  const { cards } = await deck();
  for (const c of cards) {
    for (const text of [c.upright_meaning, c.reversed_meaning]) {
      const m = maskMeaning(text, c);
      assert.ok(!m.includes(c.name), `${c.slug}: ${m}`);
      const bare = c.name.replace(/^The /, "");
      assert.ok(!new RegExp(`\\b${bare}\\b`).test(m), `${c.slug}: ${m}`);
    }
  }
});

test("every card's sky link is its own, so a sky question has one right answer", async () => {
  const { cards } = await deck();
  const seen = new Map();
  for (const c of cards) {
    const l = c.correspondence?.astrology;
    if (!l) continue;
    assert.ok(!seen.has(l), `${l} is on both ${seen.get(l)} and ${c.slug}`);
    seen.set(l, c.slug);
  }
  // 22 trumps + 36 pips (aces and courts have no single sky link).
  assert.equal(seen.size, 58);
});

test("every question has four distinct choices including the answer", async () => {
  const { cards } = await deck();
  const rand = seeded(7);
  for (const c of cards) {
    for (const kind of ["picture", "means", "meaning", "sky"]) {
      for (let i = 0; i < 3; i++) {
        const q = buildQuestion(kind, c, cards, { reversals: true, rand });
        if (kind === "sky" && !c.correspondence?.astrology) { assert.equal(q, null); continue; }
        assert.ok(q, `${kind} ${c.slug}`);
        assert.equal(q.choices.length, 4, `${kind} ${c.slug}`);
        assert.equal(new Set(q.choices.map((x) => x.id)).size, 4, `${kind} ${c.slug}`);
        assert.ok(q.choices.some((x) => x.id === q.answer), `${kind} ${c.slug}`);
      }
    }
  }
});

test("'what does this card mean' shows the card and offers four meanings, none naming its card", async () => {
  const { cards } = await deck();
  const rand = seeded(13);
  for (const c of cards) {
    for (const reversals of [false, true]) {
      const q = buildQuestion("means", c, cards, { reversals, rand });
      assert.equal(q.skill, "meaning");
      assert.equal(q.image, c.image, "the card is shown");
      assert.equal(new Set(q.choices.map((x) => x.label)).size, 4, c.slug);
      const right = q.choices.find((x) => x.id === q.answer);
      const text = q.reversed ? c.reversed_meaning : c.upright_meaning;
      assert.ok(text.startsWith(right.label.replace(/^This card/, "")) || maskMeaning(text, c).startsWith(right.label), c.slug);
      for (const ch of q.choices) {
        const owner = cards.find((x) => x.slug === ch.id);
        assert.ok(!ch.label.includes(owner.name), `${ch.label} names ${owner.name}`);
      }
    }
  }
});

test("match-the-meaning answers carry the card pictures", async () => {
  const { cards } = await deck();
  const q = buildQuestion("meaning", cards[10], cards, { rand: seeded(3) });
  assert.ok(q.choices.every((x) => x.image?.url));
});

test("recall questions have no choices and are graded against the meaning skill", async () => {
  const { cards } = await deck();
  const q = buildQuestion("recall", cards[0], cards, { rand: seeded(2) });
  assert.equal(q.choices, null);
  assert.equal(q.skill, "meaning");
  assert.match(q.stem, /^What does The Fool mean/);
});

test("a round is the chosen size from the chosen group, for every group", async () => {
  const { cards } = await deck();
  for (const g of GROUPS) {
    for (const size of [5, 10, 20]) {
      const round = buildRound(cards, { group: g.id, reversals: true, size, rand: seeded(3) });
      const expected = Math.min(size, cards.filter((c) => inGroup(c, g.id)).length);
      assert.equal(round.length, expected, `${g.id} ${size}`);
      assert.ok(round.every((q) => inGroup(q.card, g.id)), g.id);
      assert.equal(new Set(round.map((q) => q.card.slug)).size, expected, `${g.id}: no card twice`);
    }
  }
  // Sky only, over a suit: aces and courts fall back to a kind that applies.
  const skyOnly = buildRound(cards, { group: "cups", kinds: ["sky"], rand: seeded(5) });
  assert.equal(skyOnly.length, 10);
  // A fresh round with every kind on mixes them.
  const mixed = buildRound(cards, { rand: seeded(9) });
  assert.ok(new Set(mixed.map((q) => q.kind)).size >= 3);
});

test("progress is spaced: a right answer only promotes a card that is due", () => {
  const t0 = Date.UTC(2026, 11, 11, 12);
  let p = emptyProgress();
  p = recordAnswer(p, "the-fool", "meaning", true, t0);          // new → box 1, due in 1 day
  assert.equal(boxOf(p, "the-fool", "meaning"), 1);
  p = recordAnswer(p, "the-fool", "meaning", true, t0 + 60_000); // same sitting: counted, not promoted
  assert.equal(boxOf(p, "the-fool", "meaning"), 1);
  assert.equal(p.cards["the-fool"].meaning.right, 2);
  assert.equal(isDue(p, "the-fool", "meaning", t0 + DAY / 2), false);
  assert.equal(isDue(p, "the-fool", "meaning", t0 + DAY), true);
  let t = t0 + DAY;
  p = recordAnswer(p, "the-fool", "meaning", true, t);            // box 2, due in 3 days
  t += INTERVAL_DAYS[2] * DAY;
  p = recordAnswer(p, "the-fool", "meaning", true, t);            // box 3: known
  assert.equal(isKnown(p, "the-fool", "meaning"), true);
  // Skills are separate: knowing the meaning says nothing about the picture.
  assert.equal(isKnown(p, "the-fool", "picture"), false);
  // A slip on a known card drops it to box 1, not to zero, and makes it due.
  p = recordAnswer(p, "the-fool", "meaning", false, t + 1);
  assert.equal(boxOf(p, "the-fool", "meaning"), 1);
  assert.equal(isDue(p, "the-fool", "meaning", t + 2), true);
  assert.equal(p.cards["the-fool"].meaning.wrong, 1);
  assert.deepEqual(parseProgress("not json"), emptyProgress());
  assert.deepEqual(parseProgress('{"cards":null}'), emptyProgress());
  assert.equal(boxOf(parseProgress(JSON.stringify(p)), "the-fool", "meaning"), 1);
});

test("due reviews come first, then new cards", async () => {
  const { cards } = await deck();
  const now = Date.UTC(2026, 11, 11, 12);
  let p = emptyProgress();
  // Three cards answered wrong (due now), forty answered right (not due yet).
  for (const c of cards.slice(0, 3)) p = recordAnswer(p, c.slug, "picture", false, now - 1000);
  for (const c of cards.slice(3, 43)) p = recordAnswer(p, c.slug, "picture", true, now - 1000);
  assert.equal(dueCards(p, cards, ["picture"], now).length, 3);
  const picked = pickCards(cards, 10, p, seeded(4), { skills: ["picture"], now });
  for (const c of cards.slice(0, 3)) assert.ok(picked.includes(c), `${c.slug} is due and picked`);
  assert.ok(picked.every((c) => !cards.slice(3, 43).includes(c)), "new cards before not-due ones");
  const round = buildRound(cards, { kinds: ["picture"], size: "due", progress: p, now, rand: seeded(1) });
  assert.equal(round.length, 3, "a 'due now' round is exactly the due cards");
});

test("practice still favours unlearned cards once everything has been seen", async () => {
  const { cards } = await deck();
  const now = Date.UTC(2026, 11, 11, 12);
  let p = emptyProgress();
  // Everything seen and not yet due; half the deck well known.
  for (const c of cards) {
    p = recordAnswer(p, c.slug, "picture", true, now - 1000);
  }
  for (const c of cards.slice(0, 39)) p.cards[c.slug].picture.box = MAX_BOX;
  const rand = seeded(11);
  let fromKnown = 0; let total = 0;
  for (let i = 0; i < 200; i++) {
    for (const c of pickCards(cards, 5, p, rand, { skills: ["picture"], now })) {
      total++; if (isKnown(p, c.slug, "picture")) fromKnown++;
    }
  }
  assert.ok(fromKnown / total < 0.3, `${fromKnown}/${total}`);
  assert.ok(fromKnown > 0, "known cards still come up");
});

test("compare shows every rank across all four suits", async () => {
  const { cards } = await deck();
  for (const r of RANK_NAMES) {
    const row = rankAcrossSuits(cards, r);
    assert.deepEqual(row.map((c) => c.suit), ["wands", "cups", "swords", "pentacles"], r);
  }
});

test("picture questions crop the printed title off the plate", () => {
  const ui = readFileSync(new URL("../public/tarot-trainer.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../public/styles/tarot-trainer.css", import.meta.url), "utf8");
  assert.match(ui, /q\.kind === "picture" \? " tt-card-img--masked"/);
  assert.match(css, /\.tt-card-img--masked\s*\{[^}]*object-fit:\s*cover/);
});

test("the trainer is wired: route, panel, stylesheet and Atlas entry", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  assert.match(html, /id="panel-tarot-study"/);
  assert.match(html, /id="tarot-study-root"/);
  assert.match(html, /href="\/styles\/tarot-trainer\.css"/);
  assert.match(app, /import \{ mountTarotTrainer \} from "\.\/tarot-trainer\.js"/);
  assert.match(app, /\{ id: "tarot-study",[^}]*tab: "symbol-atlas"/);
  assert.match(app, /if \(id === "tarot-study"\) enterTarotStudy\(\);/);
  assert.match(app, /href="#tarot-study"/);
});

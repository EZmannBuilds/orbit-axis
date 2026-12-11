// Orbit Axis :: Tarot trainer, the screen.
//
// Two halves: Study (browse the 78 cards, read each in full, and compare one
// number or court rank across the four suits) and Practice (rounds that put
// due reviews first, then new cards). Progress is kept per skill (pictures,
// meanings, sky links) on this device only, under PROGRESS_KEY: it is a
// learning aid, not account data, and nothing about it is sent anywhere.

import {
  GROUPS, QUESTION_KINDS, PROGRESS_KEY, KNOWN_BOX, ROUND_SIZES, SKILLS, SKILL_LABEL, SKILL_OF_KIND,
  RANK_NAMES, inGroup, parseProgress, emptyProgress, boxOf, isKnown, knownCount, skillTotal,
  skillApplies, dueCards, recordAnswer, buildRound, rankAcrossSuits,
} from "./tarot-trainer-core.js";

const KIND_LABEL = {
  picture: "Name the picture",
  means: "What it means",
  meaning: "Match the meaning",
  recall: "Recall, no choices",
  sky: "Sky links",
};
const SUIT_ELEMENT = { wands: "Fire", cups: "Water", swords: "Air", pentacles: "Earth" };

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function loadProgress() {
  try { return parseProgress(localStorage.getItem(PROGRESS_KEY)); } catch { return emptyProgress(); }
}
function saveProgress(p) {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* private mode: progress lasts the visit */ }
}

function arcanaLabel(card) {
  if (card.arcana === "major") return `Major Arcana · ${card.number}`;
  return `${card.suit[0].toUpperCase()}${card.suit.slice(1)} · ${SUIT_ELEMENT[card.suit]}`;
}

function imgHtml(card, cls = "tt-card-img", { eager = false } = {}) {
  if (!card.image?.url) return `<div class="${cls} tt-card-img--blank" aria-hidden="true">${esc(card.name)}</div>`;
  return `<img class="${cls}" src="${esc(card.image.url)}" width="${card.image.width}" height="${card.image.height}" alt="" loading="${eager ? "eager" : "lazy"}" decoding="async">`;
}

function masteryLabel(box) {
  if (box >= KNOWN_BOX) return "Known";
  if (box > 0) return "Learning";
  return "New";
}
function stateClass(box) { return box >= KNOWN_BOX ? "known" : box > 0 ? "learning" : "new"; }

/**
 * @param {HTMLElement} host
 * @param {{ load: () => Promise<{cards: object[]}> }} deps
 */
export function mountTarotTrainer(host, { load }) {
  const S = {
    cards: [], progress: loadProgress(),
    view: "study", studyMode: "cards", group: "all", rank: "Two", detail: null,
    setup: { group: "all", kinds: ["picture", "means", "meaning", "sky"], reversals: false, size: 10 },
    round: null, // { questions, index, answered: null|choiceId, revealed: bool, results: [] }
    error: null, loading: true,
  };

  const say = (msg) => { const s = host.querySelector("#tt-live"); if (s) s.textContent = msg; };

  function focusFirst(sel) {
    requestAnimationFrame(() => host.querySelector(sel)?.focus({ preventScroll: false }));
  }

  function dueNow(kinds = S.setup.kinds) {
    const skills = [...new Set(kinds.map((k) => SKILL_OF_KIND[k]))];
    return dueCards(S.progress, S.cards.filter((c) => inGroup(c, S.setup.group)), skills).length;
  }

  /* ── frame ── */
  function progressHtml() {
    const due = dueCards(S.progress, S.cards).length;
    return `<div class="tt-progress" aria-label="Your progress">
      <dl class="tt-skills">
        ${SKILLS.map((s) => {
          const known = knownCount(S.progress, S.cards, s);
          const total = skillTotal(S.cards, s);
          return `<div class="tt-skill">
            <dt>${SKILL_LABEL[s]}</dt>
            <dd><span class="tt-mono">${known}</span><span class="tt-of"> of ${total}</span></dd>
            <div class="tt-bar" role="progressbar" aria-label="${SKILL_LABEL[s]} known" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${known}">
              <span style="width:${(known / Math.max(total, 1)) * 100}%"></span>
            </div>
          </div>`;
        }).join("")}
      </dl>
      <p class="tt-due">${due ? `<strong>${due}</strong> ${due === 1 ? "card is" : "cards are"} due for review.` : "Nothing due for review right now."}</p>
    </div>`;
  }

  function render() {
    if (S.loading) { host.innerHTML = `<div class="axis-shimmer" style="height:320px"></div>`; return; }
    if (S.error) {
      host.innerHTML = `<div class="o-card tt-empty"><p>${esc(S.error)}</p>
        <button type="button" class="o-btn o-btn--secondary" data-tt="retry">Try again</button></div>`;
      return;
    }
    host.innerHTML = `
      <p class="sr-only" id="tt-live" role="status" aria-live="polite"></p>
      ${progressHtml()}
      <div class="subnav">
        <div class="o-segment o-segment--block" role="group" aria-label="Trainer mode">
          <button type="button" data-tt="view" data-v="study" aria-pressed="${S.view === "study"}">Study</button>
          <button type="button" data-tt="view" data-v="practice" aria-pressed="${S.view === "practice"}">Practice</button>
        </div>
      </div>
      <div id="tt-body">${S.view === "study" ? studyHtml() : practiceHtml()}</div>`;
  }

  /* ── study ── */
  function chips(items, current, action, attr, label) {
    return `<div class="tt-chips" role="group" aria-label="${esc(label)}">
      ${items.map((it) => `<button type="button" class="atlas-chip tt-chip" data-tt="${action}" data-${attr}="${esc(it.id)}" aria-pressed="${String(current) === String(it.id)}">${esc(it.label)}</button>`).join("")}
    </div>`;
  }

  function studyHtml() {
    if (S.detail) return detailHtml(S.cards.find((c) => c.slug === S.detail));
    const modes = `<div class="tt-chips tt-modes" role="group" aria-label="How to study">
      <button type="button" class="atlas-chip tt-chip" data-tt="study-mode" data-m="cards" aria-pressed="${S.studyMode === "cards"}">Every card</button>
      <button type="button" class="atlas-chip tt-chip" data-tt="study-mode" data-m="compare" aria-pressed="${S.studyMode === "compare"}">Compare the suits</button>
    </div>`;
    return modes + (S.studyMode === "compare" ? compareHtml() : gridHtml());
  }

  function gridHtml() {
    const list = S.cards.filter((c) => inGroup(c, S.group));
    return `${chips(GROUPS, S.group, "group", "g", "Which cards")}
      <ul class="tt-grid">
        ${list.map((c) => {
          const box = boxOf(S.progress, c.slug, "meaning");
          return `<li><button type="button" class="tt-tile" data-tt="open" data-slug="${esc(c.slug)}">
            ${imgHtml(c)}
            <span class="tt-tile__name">${esc(c.name)}</span>
            <span class="tt-tile__state tt-state--${stateClass(box)}">${masteryLabel(box)}</span>
          </button></li>`;
        }).join("")}
      </ul>`;
  }

  // The same number or court rank in all four suits, side by side. The deck
  // is built as a grid, and seeing a row of it at once is how the pattern
  // becomes visible. Only the approved meanings are shown; the question at
  // the top asks the learner to find the pattern rather than stating one.
  function compareHtml() {
    const row = rankAcrossSuits(S.cards, S.rank);
    return `${chips(RANK_NAMES.map((r) => ({ id: r, label: r })), S.rank, "rank", "r", "Which number or rank")}
      <p class="tt-compare__ask">What do these four share? What changes from one suit to the next?</p>
      <ul class="tt-compare">
        ${row.map((c) => `<li class="tt-compare__card">
          <button type="button" class="tt-compare__open" data-tt="open" data-slug="${esc(c.slug)}">
            ${imgHtml(c, "tt-card-img tt-card-img--compare")}
            <span class="tt-compare__name">${esc(c.name)}</span>
            <span class="tt-kicker">${esc(SUIT_ELEMENT[c.suit])}${c.correspondence?.astrology ? ` · ${esc(c.correspondence.astrology)}` : ""}</span>
          </button>
          <p class="tt-compare__meaning">${esc(c.upright_meaning)}</p>
        </li>`).join("")}
      </ul>`;
  }

  function skillLine(card) {
    return SKILLS.filter((s) => skillApplies(card, s)).map((s) => {
      const box = boxOf(S.progress, card.slug, s);
      return `<span class="tt-skillchip tt-state--${stateClass(box)}">${SKILL_LABEL[s]}: ${masteryLabel(box)}</span>`;
    }).join("");
  }

  function detailHtml(card) {
    if (!card) return "";
    const list = S.studyMode === "compare" ? S.cards : S.cards.filter((c) => inGroup(c, S.group));
    const i = list.findIndex((c) => c.slug === card.slug);
    const prev = list[(i - 1 + list.length) % list.length];
    const next = list[(i + 1) % list.length];
    const corr = card.correspondence;
    return `
      <div class="tt-detail">
        <button type="button" class="o-btn o-btn--utility tt-back" data-tt="close">← ${S.studyMode === "compare" ? "Back to compare" : "All cards"}</button>
        <div class="tt-detail__layout">
          <div class="tt-detail__art">${imgHtml(card, "tt-card-img tt-card-img--large")}</div>
          <div class="tt-detail__text">
            <p class="tt-kicker">${esc(arcanaLabel(card))}</p>
            <h2 class="tt-detail__name" id="tt-detail-title" tabindex="-1">${esc(card.name)}</h2>
            <p class="tt-skillline">${skillLine(card)}</p>
            ${corr?.astrology ? `<p class="tt-sky">Traditionally linked to <strong>${esc(corr.astrology)}</strong></p>` : ""}
            <section class="tt-meaning">
              <h3>Upright</h3>
              <p>${esc(card.upright_meaning)}</p>
              <p class="tt-prompt">${esc(card.upright_prompt)}</p>
            </section>
            ${card.reversed_meaning ? `<section class="tt-meaning">
              <h3>Reversed</h3>
              <p>${esc(card.reversed_meaning)}</p>
              <p class="tt-prompt">${esc(card.reversed_prompt)}</p>
              <p class="tt-note">Reversed meanings are optional. Many readers leave them out while they learn, and some never use them.</p>
            </section>` : ""}
            ${corr?.detail?.length ? `<details class="tt-corr">
              <summary>Golden Dawn correspondences</summary>
              ${corr.title ? `<p class="tt-corr__title">“${esc(corr.title)}”</p>` : ""}
              <ul>${corr.detail.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
              <p class="tt-corr__src">From Book T (1912) and Liber 777 (1909). These are what the tradition attaches the card to, not part of its meaning, and not a reading of today's sky.</p>
            </details>` : ""}
          </div>
        </div>
        <nav class="tt-pager" aria-label="Other cards">
          <button type="button" class="o-btn o-btn--secondary" data-tt="open" data-slug="${esc(prev.slug)}">← ${esc(prev.name)}</button>
          <button type="button" class="o-btn o-btn--secondary" data-tt="open" data-slug="${esc(next.slug)}">${esc(next.name)} →</button>
        </nav>
      </div>`;
  }

  /* ── practice ── */
  function practiceHtml() {
    const R = S.round;
    if (!R) return setupHtml();
    if (R.index >= R.questions.length) return summaryHtml();
    return questionHtml(R.questions[R.index], R);
  }

  function setupHtml() {
    const st = S.setup;
    const due = dueNow();
    const sizes = [...ROUND_SIZES.map((n) => ({ id: n, label: `${n}` })), { id: "due", label: due ? `Due now (${due})` : "Due now" }];
    return `<section class="o-card tt-setup" aria-labelledby="tt-setup-title">
      <h2 class="u-card-title" id="tt-setup-title" tabindex="-1">Practice round</h2>
      <p class="tt-muted">Cards due for review come first, then cards you haven't tried yet. A card moves up only when you get it right on a day it's due, so knowing one takes a few days, not one sitting.</p>
      <h3 class="tt-label">Cards</h3>
      ${chips(GROUPS, st.group, "setup-group", "g", "Which cards")}
      <h3 class="tt-label">Questions</h3>
      <div class="tt-chips" role="group" aria-label="Question types">
        ${QUESTION_KINDS.map((k) => `<button type="button" class="atlas-chip tt-chip" data-tt="setup-kind" data-k="${k}" aria-pressed="${st.kinds.includes(k)}">${KIND_LABEL[k]}</button>`).join("")}
      </div>
      <h3 class="tt-label">How many</h3>
      ${chips(sizes, st.size, "setup-size", "n", "Round size")}
      <label class="tt-check"><input type="checkbox" data-tt="setup-rev" ${st.reversals ? "checked" : ""}> Include reversed meanings</label>
      <button type="button" class="o-btn o-btn--primary tt-start" data-tt="start" ${st.kinds.length ? "" : "disabled"}>Start</button>
    </section>`;
  }

  function questionHtml(q, R) {
    const head = `<p class="tt-kicker">Question ${R.index + 1} of ${R.questions.length} · ${KIND_LABEL[q.kind]}</p>
      <h2 class="tt-q__stem" id="tt-q-stem" tabindex="-1">${esc(q.stem)}</h2>`;
    const meaning = q.reversed ? q.card.reversed_meaning : q.card.upright_meaning;
    const nextBtn = `<button type="button" class="o-btn o-btn--primary" data-tt="next" id="tt-next">${R.index + 1 < R.questions.length ? "Next question" : "See results"}</button>`;

    // Recall: say it to yourself, then check against the approved text.
    if (q.kind === "recall") {
      return `<section class="tt-question" aria-labelledby="tt-q-stem">
        ${head}
        <div class="tt-q__art">${imgHtml(q.card, `tt-card-img tt-card-img--quiz${q.reversed ? " tt-card-img--reversed" : ""}`, { eager: true })}</div>
        ${!R.revealed
          ? `<p class="tt-muted">Put it in your own words first, out loud or in your head. Then check.</p>
             <button type="button" class="o-btn o-btn--primary" data-tt="reveal" id="tt-reveal">Show the meaning</button>`
          : `<blockquote class="tt-q__prompt">${esc(meaning)}</blockquote>
             ${R.answered === null
               ? `<p class="tt-label">Did you have the gist?</p>
                  <div class="tt-choices">
                    <button type="button" class="tt-choice" data-tt="answer" data-id="yes" id="tt-yes">I had it</button>
                    <button type="button" class="tt-choice" data-tt="answer" data-id="no">Not yet</button>
                  </div>`
               : `<div class="tt-feedback ${R.answered === "yes" ? "is-right" : "is-wrong"}">
                    <p class="tt-feedback__verdict">${R.answered === "yes" ? "Noted." : "It will come back soon."}</p>
                    ${nextBtn}
                  </div>`}`}
      </section>`;
    }

    const done = R.answered !== null;
    const right = done && R.answered === q.answer;
    const answerLabel = q.choices.find((c) => c.id === q.answer)?.label ?? q.card.name;
    return `<section class="tt-question" aria-labelledby="tt-q-stem">
      ${head}
      ${q.image ? `<div class="tt-q__art">${imgHtml(q.card, `tt-card-img tt-card-img--quiz${q.kind === "picture" ? " tt-card-img--masked" : ""}${q.reversed ? " tt-card-img--reversed" : ""}`, { eager: true })}</div>` : ""}
      ${q.prompt ? `<blockquote class="tt-q__prompt">${esc(q.prompt)}</blockquote>` : ""}
      <div class="tt-choices${q.choices.some((c) => c.image) ? " tt-choices--cards" : ""}${q.kind === "means" ? " tt-choices--long" : ""}">
        ${q.choices.map((c) => {
          let state = "";
          if (done && c.id === q.answer) state = "tt-choice--right";
          else if (done && c.id === R.answered) state = "tt-choice--wrong";
          const art = c.image ? imgHtml({ name: c.label, image: c.image }, "tt-card-img tt-choice__img", { eager: true }) : "";
          return `<button type="button" class="tt-choice ${state}" data-tt="answer" data-id="${esc(c.id)}" ${done ? "disabled" : ""}>${art}<span>${esc(c.label)}</span></button>`;
        }).join("")}
      </div>
      ${done ? `<div class="tt-feedback ${right ? "is-right" : "is-wrong"}">
        <p class="tt-feedback__verdict">${right ? "Right." : q.kind === "means" ? "Not quite. The highlighted answer is the one." : `Not quite. It's ${esc(answerLabel)}.`}</p>
        <div class="tt-feedback__card">
          ${imgHtml(q.card, "tt-card-img tt-card-img--thumb")}
          <p><strong>${esc(q.card.name)}${q.reversed ? ", reversed" : ""}.</strong> ${esc(meaning)}</p>
        </div>
        ${nextBtn}
      </div>` : ""}
    </section>`;
  }

  function summaryHtml() {
    const R = S.round;
    const right = R.results.filter((r) => r.correct).length;
    const missed = [...new Map(R.results.filter((r) => !r.correct).map((r) => [r.card.slug, r.card])).values()];
    const due = dueNow();
    return `<section class="o-card tt-summary" aria-labelledby="tt-sum-title">
      <h2 class="tt-summary__score" id="tt-sum-title" tabindex="-1"><span class="tt-mono">${right}</span> of ${R.results.length}</h2>
      <p class="tt-muted">${right === R.results.length ? "A clean round." : "The cards you missed are due again now."}${due ? "" : " Nothing else is due, so tomorrow is a good time for the next round."}</p>
      ${missed.length ? `<h3 class="tt-label">Worth another look</h3>
        <ul class="tt-missed">${missed.map((c) => `<li><button type="button" class="tt-missed__item" data-tt="study-card" data-slug="${esc(c.slug)}">${imgHtml(c, "tt-card-img tt-card-img--thumb")}<span>${esc(c.name)}</span></button></li>`).join("")}</ul>` : ""}
      <div class="tt-summary__actions">
        <button type="button" class="o-btn o-btn--primary" data-tt="start">Another round</button>
        <button type="button" class="o-btn o-btn--secondary" data-tt="setup">Change settings</button>
      </div>
    </section>`;
  }

  /* ── events ── */
  host.addEventListener("click", (event) => {
    const el = event.target.closest("[data-tt]");
    if (!el || !host.contains(el)) return;
    const act = el.dataset.tt;
    if (act === "retry") return start();
    if (act === "view") { S.view = el.dataset.v; S.detail = null; render(); return; }
    if (act === "study-mode") { S.studyMode = el.dataset.m; render(); return; }
    if (act === "group") { S.group = el.dataset.g; render(); return; }
    if (act === "rank") { S.rank = el.dataset.r; render(); return; }
    if (act === "open") { S.detail = el.dataset.slug; render(); host.scrollIntoView({ block: "start" }); focusFirst("#tt-detail-title"); return; }
    if (act === "close") { const slug = S.detail; S.detail = null; render(); focusFirst(`[data-tt="open"][data-slug="${slug}"]`); return; }
    if (act === "study-card") { S.view = "study"; S.studyMode = "cards"; S.group = "all"; S.detail = el.dataset.slug; render(); focusFirst("#tt-detail-title"); return; }
    if (act === "setup-group") { S.setup.group = el.dataset.g; render(); return; }
    if (act === "setup-size") { const n = el.dataset.n; S.setup.size = n === "due" ? "due" : Number(n); render(); return; }
    if (act === "setup-kind") {
      const k = el.dataset.k;
      S.setup.kinds = S.setup.kinds.includes(k) ? S.setup.kinds.filter((x) => x !== k) : [...S.setup.kinds, k];
      render(); return;
    }
    if (act === "setup") { S.round = null; render(); focusFirst("#tt-setup-title"); return; }
    if (act === "start") {
      const questions = buildRound(S.cards, { ...S.setup, progress: S.progress });
      S.round = { questions, index: 0, answered: null, revealed: false, results: [] };
      render(); preloadNext(); focusFirst("#tt-q-stem"); return;
    }
    if (act === "reveal") { S.round.revealed = true; render(); focusFirst("#tt-yes"); return; }
    if (act === "answer") {
      const R = S.round; const q = R.questions[R.index];
      if (R.answered !== null) return;
      R.answered = el.dataset.id;
      const correct = R.answered === q.answer;
      R.results.push({ card: q.card, correct });
      S.progress = recordAnswer(S.progress, q.card.slug, q.skill, correct);
      saveProgress(S.progress);
      render();
      if (q.kind !== "recall") {
        say(correct ? "Right." : `Not quite. The answer is ${q.kind === "means" ? "the highlighted meaning" : q.choices.find((c) => c.id === q.answer)?.label ?? q.card.name}.`);
      }
      focusFirst("#tt-next");
      return;
    }
    if (act === "next") {
      S.round.index += 1; S.round.answered = null; S.round.revealed = false;
      preloadNext();
      render();
      focusFirst(S.round.index >= S.round.questions.length ? "#tt-sum-title" : "#tt-q-stem");
    }
  });

  host.addEventListener("change", (event) => {
    if (event.target.matches('[data-tt="setup-rev"]')) S.setup.reversals = event.target.checked;
  });

  // Fetch the following question's artwork while this one is being read, so
  // the card is there the moment Next is pressed.
  function preloadNext() {
    const q = S.round?.questions[S.round.index + 1];
    if (q?.image?.url) { const i = new Image(); i.src = q.image.url; }
  }

  async function start() {
    S.loading = true; S.error = null; render();
    try {
      const data = await load();
      if (!Array.isArray(data?.cards) || !data.cards.length) throw new Error("empty");
      S.cards = data.cards;
    } catch {
      S.error = "The deck couldn't be loaded just now. Check your connection and try again.";
    }
    S.loading = false;
    render();
  }

  start();
  return {
    refresh() { S.progress = loadProgress(); if (!S.loading) render(); },
    isKnown: (slug) => isKnown(S.progress, slug),
  };
}

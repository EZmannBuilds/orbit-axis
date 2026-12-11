// Orbit Axis :: the Tarot trainer's deck.
//
// The trainer needs every card at once: both meanings, both reflection
// prompts, the artwork, and the traditional correspondences. That is a
// different shape from a draw, which reveals ONE orientation of a few cards,
// so it gets its own presenter rather than stretching presentCard().
//
// Everything here is authored or sourced elsewhere and only assembled:
//   - meanings and prompts: the owner-approved deck (draft-deck.js)
//   - correspondences:      Book T and Liber 777 (correspondences.js)
// Nothing is generated, and nothing a client sends can change it. The quiz
// questions are built on the client FROM this payload, so a wrong answer can
// only ever be wrong against the deck the server shipped.

import { imageUrl } from "./deck.js";
import { correspondenceFor, CORRESPONDENCES_VERSION } from "./correspondences.js";

export const STUDY_CONTRACT_VERSION = "tarot-study-v1";

const RANK_WORD = { page: "Page", knight: "Knight", queen: "Queen", king: "King" };

/**
 * The few correspondence facts a learner meets first, as short plain strings.
 * The full record (angels, worlds, paths) stays on the server: it is reference
 * depth for a later screen, not something to quiz a beginner on.
 *
 * `astrology` is the one-line link to the sky ("Mars in Aries", "Mercury",
 * "Aries"), or null where the tradition gives none (aces, pages).
 */
export function correspondenceSummary(slug) {
  const c = correspondenceFor(slug);
  if (!c) return null;
  const out = { title: c.title ?? null, element: c.element ?? null, astrology: null, detail: [] };

  if (c.arcana === "major") {
    const a = c.attribution;
    if (a?.name) {
      out.astrology = a.name;
      out.detail.push(`${a.kind === "planet" ? "Planet" : a.kind === "sign" ? "Sign" : "Element"}: ${a.name}`);
    }
    if (c.hebrew_letter) {
      out.detail.push(`Hebrew letter: ${c.hebrew_letter.name} ${c.hebrew_letter.glyph} (“${c.hebrew_letter.meaning}”)`);
    }
    if (c.path?.number) out.detail.push(`Path ${c.path.number} on the Tree of Life`);
  } else if (c.kind === "pip" && c.decan) {
    out.astrology = `${c.decan.ruler} in ${c.decan.sign}`;
    out.detail.push(`Decan: ${c.decan.ordinal} decan of ${c.decan.sign}, ruled by ${c.decan.ruler}`);
    if (c.sephirah) out.detail.push(`Sephirah: ${c.sephirah.name}, ${c.sephirah.gloss}`);
  } else if (c.kind === "ace") {
    out.detail.push(`The root of ${c.element}`);
    if (c.sephirah) out.detail.push(`Sephirah: ${c.sephirah.name}, ${c.sephirah.gloss}`);
  } else if (c.kind === "court") {
    if (c.sub_element?.label) out.detail.push(`${RANK_WORD[c.rank] ?? "Court"}: ${c.sub_element.label}`);
    if (c.rules?.from && c.rules?.to) {
      out.detail.push(`Rules ${c.rules.from.degree}° ${c.rules.from.sign} to ${c.rules.to.degree}° ${c.rules.to.sign}`);
    }
  }
  if (out.element) out.detail.unshift(`Element: ${out.element}`);
  return out;
}

/** One card as the trainer sees it: both orientations, never provenance. */
export function presentStudyCard(card) {
  return {
    slug: card.slug,
    name: card.name,
    arcana: card.arcana,
    suit: card.suit ?? null,
    number: card.number,
    upright_meaning: card.upright_meaning,
    upright_prompt: card.reflection_prompt,
    reversed_meaning: card.reversed_meaning ?? null,
    reversed_prompt: card.reversed_prompt ?? null,
    image: card.image
      ? { url: imageUrl(card.image.path), width: card.image.width, height: card.image.height }
      : null,
    correspondence: correspondenceSummary(card.slug),
  };
}

export function studyDeck(cards) {
  return {
    contract_version: STUDY_CONTRACT_VERSION,
    correspondences_version: CORRESPONDENCES_VERSION,
    cards: cards.map(presentStudyCard),
  };
}

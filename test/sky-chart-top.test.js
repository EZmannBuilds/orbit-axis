// Erik, 2026-12-08: "for the sky, I said I want the graph at the top."
// The Sky Explorer must be the first thing under the view switch on BOTH sky
// views, ahead of the personal reading and the positions list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const HTML = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

function panel(id) {
  const start = HTML.indexOf(`id="${id}"`);
  const end = HTML.indexOf('class="workspace-panel"', start + 1);
  return HTML.slice(start, end);
}

test("Your sky: the chart sits right under the view switch, above the reading", () => {
  const p = panel("panel-transits");
  const nav = p.indexOf('aria-label="Sky views"');
  const chart = p.indexOf('id="sky-orbit"');
  assert.ok(nav > 0 && chart > nav, "chart after the switch");
  for (const after of ['id="transits-context"', 'id="transits-switcher"', 'id="transits-status"', 'id="transits-body"', 'id="events-timeline"']) {
    assert.ok(p.indexOf(after) > chart, `${after} below the chart`);
  }
});

test("Everyone's sky: the chart sits right under the view switch, above the list", () => {
  const p = panel("panel-positions");
  const nav = p.indexOf('aria-label="Sky views"');
  const chart = p.indexOf('id="positions-explorer"');
  assert.ok(nav > 0 && chart > nav, "chart after the switch");
  for (const after of ['id="positions-status"', 'id="positions-summary"', 'id="positions-list"']) {
    assert.ok(p.indexOf(after) > chart, `${after} below the chart`);
  }
});

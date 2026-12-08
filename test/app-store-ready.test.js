// App Store readiness (2026-12-08). These pin the facts the App Store privacy
// answers and the legal pages depend on, so one cannot drift from the other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MANIFEST = read("ios/App/App/PrivacyInfo.xcprivacy");
const PLIST = read("ios/App/App/Info.plist");
const PBX = read("ios/App/App.xcodeproj/project.pbxproj");
const ANALYTICS = read("public/analytics.js");
const PRIVACY = read("public/privacy.html");
const TERMS = read("public/terms.html");

test("the privacy manifest is bundled, declares no tracking and no usage analytics", () => {
  assert.match(PBX, /PrivacyInfo\.xcprivacy in Resources/);
  assert.match(MANIFEST, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.doesNotMatch(MANIFEST, /<string>NSPrivacyCollectedDataTypeProductInteraction<\/string>/);
  assert.doesNotMatch(MANIFEST, /PurposeAnalytics<\/string>/);
  for (const t of ["EmailAddress", "OtherUserContent", "UserID"]) {
    assert.match(MANIFEST, new RegExp(`<string>NSPrivacyCollectedDataType${t}</string>`));
  }
});

test("export compliance is answered in Info.plist", () => {
  assert.match(PLIST, /<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
});

test("analytics never counts inside the iPhone app, and honours the switch", () => {
  const begin = ANALYTICS.slice(ANALYTICS.indexOf("function begin()"));
  assert.match(begin.slice(0, 200), /isNativeShell\(\) \|\| optedOut\(\) \|\| privacySignalled\(\)/);
  assert.match(ANALYTICS, /OPT_OUT_KEY = "orbit\.analytics\.optOut"/);
});

test("the legal pages say what the app does", () => {
  assert.doesNotMatch(PRIVACY, /nobody\s+to share it with/);
  assert.match(PRIVACY, /It does not record the usage counts/);
  assert.match(PRIVACY, /<td>Stripe<\/td>/);
  assert.match(TERMS, /Apple and its subsidiaries are\s+third-party beneficiaries/);
  assert.match(TERMS, /iPhone app sells nothing/);
  assert.doesNotMatch(PRIVACY + TERMS, /More → Account/);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../lib/analytics/lot-events.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const measurementId = "G-TEST";
const origin = "https://prleiloes.test";
const lotPath = "/leiloes/primavera/lotes/novilha-7";

function setup(consent = "granted") {
  const loaded = { exports: {} };
  const storage = new Map();
  const window = new EventTarget();
  window.location = { origin, pathname: lotPath };
  const events = [];
  window.gtag = (command, name, fields) => events.push({ command, name, fields: { ...fields } });
  runInNewContext(compiled, {
    exports: loaded.exports,
    window,
    Event,
    URLSearchParams,
    localStorage: {
      getItem: () => consent,
      setItem: (_, value) => { consent = value; },
    },
    sessionStorage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  const analytics = loaded.exports;
  function navigate(path) {
    window.location.pathname = path;
    analytics.publishAnalyticsRoute(path, measurementId);
  }
  return { analytics, events, navigate, window };
}

test("counts a confirmed public lot once per navigation and keeps clicks specific", () => {
  const { analytics, events, navigate } = setup();
  navigate(lotPath);
  analytics.trackLotView("primavera", "wrong-lot");
  analytics.trackLotClick("lot_interest_click", "interest_form");
  assert.equal(events.length, 0);

  analytics.trackLotView("primavera", "novilha-7");
  analytics.trackLotView("primavera", "novilha-7");
  analytics.trackLotClick("lot_interest_click", "interest_form");
  analytics.trackLotClick("generate_lead", "interest_form");
  analytics.trackLotClick("lot_whatsapp_click", "lot_contact");
  navigate("/leiloes/primavera");
  analytics.trackLotClick("lot_interest_click", "interest_form");
  navigate(lotPath);
  analytics.trackLotView("primavera", "novilha-7");

  assert.deepEqual(events.map(({ name, fields }) => [name, fields.placement]), [
    ["lot_view", "lot_detail"],
    ["lot_interest_click", "interest_form"],
    ["generate_lead", "interest_form"],
    ["lot_whatsapp_click", "lot_contact"],
    ["lot_view", "lot_detail"],
  ]);
  assert.deepEqual(events[1].fields, {
    auction_slug: "primavera", lot_slug: "novilha-7", placement: "interest_form",
    page_location: origin + lotPath, send_to: measurementId,
  });
});

test("attributes the signup funnel only to a known lot and omits the return query", () => {
  const { analytics, events, navigate } = setup();
  navigate(lotPath);
  analytics.trackLotView("primavera", "novilha-7");
  navigate("/cadastro");
  analytics.trackLotRegistrationStart("/leiloes/another/lotes/another");
  analytics.trackLotRegistrationStart("https://other.test" + lotPath);
  const returnTo = lotPath + "?token=synthetic#form";
  analytics.trackLotRegistrationStart(returnTo);
  analytics.trackLotRegistrationStart(returnTo);
  analytics.trackEmailSignUp(returnTo);
  analytics.trackEmailSignUp(returnTo);

  assert.deepEqual(events.slice(1).map(({ name }) => name), ["lot_registration_start", "sign_up"]);
  assert.deepEqual(events[2].fields, {
    auction_slug: "primavera", lot_slug: "novilha-7", placement: "registration_form",
    method: "email", page_location: origin + "/cadastro", send_to: measurementId,
  });
});

test("blocks denied consent and keeps later standalone signups free of stale attribution", () => {
  const { analytics, events, navigate } = setup("denied");
  navigate(lotPath);
  analytics.trackLotView("primavera", "novilha-7");
  analytics.trackLotClick("lot_whatsapp_click", "lot_contact");
  assert.equal(events.length, 0);
  analytics.saveAnalyticsConsent("granted");
  analytics.trackLotView("primavera", "novilha-7");
  analytics.saveAnalyticsConsent("denied");
  analytics.forgetLotOrigin();
  analytics.trackLotClick("lot_whatsapp_click", "lot_contact");
  navigate("/cadastro");
  analytics.trackEmailSignUp(lotPath);
  analytics.saveAnalyticsConsent("granted");
  analytics.trackLotRegistrationStart(lotPath);
  analytics.trackEmailSignUp(lotPath);

  assert.deepEqual(events.map(({ name }) => name), ["lot_view", "sign_up"]);
  assert.deepEqual(events[1].fields, {
    placement: "registration_form", method: "email",
    page_location: origin + "/cadastro", send_to: measurementId,
  });
});

test("renews consent for Himetrica and delivers the current lot view once to each tracker", () => {
  const { analytics, events, navigate, window } = setup();
  navigate(lotPath);
  analytics.trackLotView("primavera", "novilha-7");
  assert.equal(analytics.getHimetricaConsent(), false);

  analytics.saveAnalyticsConsent("granted");
  analytics.publishAnalyticsRoute(lotPath, measurementId, true);
  analytics.trackLotView("primavera", "novilha-7");
  analytics.trackLotView("primavera", "novilha-7");

  const himetrica = [];
  window.himetrica = { track: (name, fields) => himetrica.push({ name, fields: { ...fields } }) };
  analytics.flushHimetricaEvents();
  analytics.trackLotView("primavera", "novilha-7");
  assert.deepEqual(events.map(({ name }) => name), ["lot_view"]);
  assert.deepEqual(himetrica, [{ name: "lot_view", fields: {
    auction_slug: "primavera", lot_slug: "novilha-7", placement: "lot_detail",
  } }]);

  analytics.saveAnalyticsConsent("denied");
  analytics.trackLotClick("generate_lead", "interest_form");
  assert.equal(events.length, 1);
  assert.equal(himetrica.length, 1);
});

test("avoids Himetrica calls on handoff and broadcast pages or URLs containing a token", () => {
  const { analytics, navigate, window } = setup("granted-with-himetrica");
  navigate(lotPath);
  analytics.publishAnalyticsRoute(lotPath, undefined, true);
  window.location.search = "?returnTo=%2Fsso%3Fticket%3Dsynthetic";
  assert.equal(analytics.trackHimetricaEvent("lot_view", {}), false);
  assert.equal(analytics.isHimetricaPage("/sso"), false);
  assert.equal(analytics.isHimetricaPage("/broadcast/auction/id"), false);
  assert.equal(analytics.isHimetricaPage(lotPath, "?utm_source=newsletter"), true);
});

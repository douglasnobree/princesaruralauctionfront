const consentKey = "prleiloes-analytics-consent";
const routeEvent = "prleiloes-analytics-route";
const lotOriginKey = "prleiloes-analytics-last-lot";
const lotPathPattern = /^\/leiloes\/([a-z0-9_-]+)\/lotes\/([a-z0-9_-]+)\/?(?:[?#]|$)/i;

type Consent = "granted" | "denied";
type StoredConsent = Consent | "granted-with-himetrica";
type HimetricaProperties = Record<string, string | number | boolean>;
type Lot = { auction_slug: string; lot_slug: string };
type LotClick =
  | ["lot_interest_click" | "generate_lead", "interest_form"]
  | ["lot_whatsapp_click", "lot_contact"];

let consentForThisPage: StoredConsent | undefined;
let route: { pathname: string; measurementId?: string; himetricaActive: boolean } = {
  pathname: "", himetricaActive: false,
};
const pendingHimetricaEvents: { name: string; properties: HimetricaProperties; path: string }[] = [];
let visibleLot: Lot | undefined;
let lastLotPath: string | undefined;
const sent = new Set<string>();

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    himetrica?: {
      track: (name: string, properties?: HimetricaProperties) => void;
      identify: (user: { userId?: string; name?: string; email?: string } & Record<string, unknown>) => void;
      reset?: () => void;
    };
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

export function subscribeToConsent(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(consentKey, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(consentKey, onChange);
  };
}

function readConsent() {
  if (consentForThisPage) return consentForThisPage;
  try {
    const saved = localStorage.getItem(consentKey);
    return saved === "granted" || saved === "denied" || saved === "granted-with-himetrica" ? saved : "undecided";
  } catch {
    return "undecided";
  }
}

export function getConsent() {
  const saved = readConsent();
  return saved === "granted-with-himetrica" ? "granted" : saved;
}

export const getHimetricaConsent = () => readConsent() === "granted-with-himetrica";

export function saveAnalyticsConsent(choice: Consent) {
  const saved = choice === "granted" ? "granted-with-himetrica" : "denied";
  try {
    localStorage.setItem(consentKey, saved);
    consentForThisPage = undefined;
  } catch {
    consentForThisPage = saved;
  }
  if (choice === "denied") pendingHimetricaEvents.length = 0;
  window.dispatchEvent(new Event(consentKey));
}

export function isHimetricaPage(path: string, search = "") {
  if (/^\/(?:sso|broadcast)(?:\/|$)/i.test(path)) return false;
  return !Array.from(new URLSearchParams(search)).some(([key, value]) =>
    /^(?:ticket|token)$/i.test(key) || /[?&](?:ticket|token)=/i.test(value),
  );
}

export function trackHimetricaEvent(name: string, properties: HimetricaProperties) {
  if (!route.himetricaActive || !getHimetricaConsent() || !isHimetricaPage(window.location.pathname, window.location.search)) return false;
  try {
    if (window.himetrica) window.himetrica.track(name, properties);
    else {
      if (pendingHimetricaEvents.length >= 30) return false;
      pendingHimetricaEvents.push({ name, properties, path: window.location.pathname });
    }
    return true;
  } catch {
    // Analytics must not interrupt user actions.
    return false;
  }
}

export function flushHimetricaEvents() {
  for (const event of pendingHimetricaEvents.splice(0)) {
    if (event.path === window.location.pathname) trackHimetricaEvent(event.name, event.properties);
  }
}

export function forgetLotOrigin() {
  lastLotPath = undefined;
  try {
    sessionStorage.removeItem(lotOriginKey);
  } catch {
    // Storage can be blocked.
  }
}

export function publishAnalyticsRoute(pathname: string, measurementId?: string, himetricaActive = false) {
  if (route.pathname === pathname && route.measurementId === measurementId && route.himetricaActive === himetricaActive) return;
  if (route.pathname !== pathname) {
    sent.clear();
    visibleLot = undefined;
  }
  route = { pathname, measurementId, himetricaActive };
  window.dispatchEvent(new Event(routeEvent));
}

export function subscribeToAnalyticsRoute(onChange: () => void) {
  window.addEventListener(routeEvent, onChange);
  return () => window.removeEventListener(routeEvent, onChange);
}

export const getAnalyticsRoute = () => route.measurementId || route.himetricaActive ? route : null;
export const getServerAnalyticsRoute = () => null;

function lotFromPath(path: string): Lot | undefined {
  const matched = lotPathPattern.exec(path);
  if (matched) return { auction_slug: matched[1], lot_slug: matched[2] };
}

function lotRegistrationOrigin(returnTo: string) {
  const lot = lotFromPath(returnTo);
  if (!lot) return;
  const lotPath = `/leiloes/${lot.auction_slug}/lotes/${lot.lot_slug}`;
  let knownPath = lastLotPath;
  if (!knownPath) {
    try {
      knownPath = sessionStorage.getItem(lotOriginKey) ?? undefined;
    } catch {
      // Attribution is available in memory for this document.
    }
  }
  if (knownPath === lotPath) return lot;
}

function sendEvent(
  name: "lot_view" | "lot_registration_start" | "sign_up" | LotClick[0],
  params: Record<string, string>,
  onceKey?: string,
) {
  const { pathname, measurementId } = route;
  if (getConsent() !== "granted" || pathname !== window.location.pathname) return;

  const himetricaKey = onceKey && `himetrica:${onceKey}`;
  if (!himetricaKey || !sent.has(himetricaKey)) {
    const tracked = trackHimetricaEvent(name, params);
    if (tracked && himetricaKey) sent.add(himetricaKey);
  }

  const googleKey = onceKey && `google:${onceKey}`;
  if (!measurementId || window[`ga-disable-${measurementId}`] || !window.gtag || (googleKey && sent.has(googleKey))) return;
  try {
    window.gtag("event", name, {
      ...params,
      page_location: window.location.origin + pathname,
      send_to: measurementId,
    });
    if (googleKey) sent.add(googleKey);
  } catch {
    // Analytics must not interrupt user actions.
  }
}

export function trackLotView(auctionSlug: string, lotSlug: string) {
  const { pathname, measurementId, himetricaActive } = route;
  const lot = lotFromPath(pathname);
  if ((!measurementId && !himetricaActive) || getConsent() !== "granted" || pathname !== window.location.pathname ||
      lot?.auction_slug !== auctionSlug || lot.lot_slug !== lotSlug) return;
  visibleLot = lot;
  lastLotPath = `/leiloes/${auctionSlug}/lotes/${lotSlug}`;
  try {
    sessionStorage.setItem(lotOriginKey, lastLotPath);
  } catch {
    // Attribution is available in memory for this document.
  }
  sendEvent("lot_view", { ...lot, placement: "lot_detail" }, "lot_view");
}

export function trackLotClick(...[event, placement]: LotClick) {
  if (visibleLot) sendEvent(event, { ...visibleLot, placement });
}

export function trackLotRegistrationStart(returnTo: string) {
  if (route.pathname !== "/cadastro") return;
  const lot = lotRegistrationOrigin(returnTo);
  if (lot) sendEvent("lot_registration_start", { ...lot, placement: "registration_form" },
    `lot_registration_start:${lot.auction_slug}/${lot.lot_slug}`);
}

export function trackEmailSignUp(returnTo: string) {
  if (route.pathname !== "/cadastro") return;
  sendEvent("sign_up", {
    ...lotRegistrationOrigin(returnTo),
    placement: "registration_form",
    method: "email",
  }, "sign_up");
}

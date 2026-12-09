const consentKey = "prleiloes-analytics-consent";
const routeEvent = "prleiloes-analytics-route";
const lotOriginKey = "prleiloes-analytics-last-lot";
const lotPathPattern = /^\/leiloes\/([a-z0-9_-]+)\/lotes\/([a-z0-9_-]+)\/?(?:[?#]|$)/i;

type Consent = "granted" | "denied";
type Lot = { auction_slug: string; lot_slug: string };
type LotClick =
  | ["lot_interest_click" | "generate_lead", "interest_form"]
  | ["lot_whatsapp_click", "lot_contact"];

let consentForThisPage: Consent | undefined;
let pathname = "";
let measurementId: string | undefined;
let visibleLot: Lot | undefined;
let lastLotPath: string | undefined;
const sent = new Set<string>();

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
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

export function getConsent() {
  if (consentForThisPage) return consentForThisPage;
  try {
    const saved = localStorage.getItem(consentKey);
    return saved === "granted" || saved === "denied" ? saved : "undecided";
  } catch {
    return "undecided";
  }
}

export function saveAnalyticsConsent(choice: Consent) {
  try {
    localStorage.setItem(consentKey, choice);
    consentForThisPage = undefined;
  } catch {
    consentForThisPage = choice;
  }
  window.dispatchEvent(new Event(consentKey));
}

export function forgetLotOrigin() {
  lastLotPath = undefined;
  try {
    sessionStorage.removeItem(lotOriginKey);
  } catch {
    // Storage can be blocked.
  }
}

export function publishAnalyticsRoute(nextPath: string, activeId?: string) {
  if (pathname === nextPath && measurementId === activeId) return;
  if (pathname !== nextPath) {
    sent.clear();
    visibleLot = undefined;
  }
  pathname = nextPath;
  measurementId = activeId;
  window.dispatchEvent(new Event(routeEvent));
}

export function subscribeToAnalyticsRoute(onChange: () => void) {
  window.addEventListener(routeEvent, onChange);
  return () => window.removeEventListener(routeEvent, onChange);
}

export const getAnalyticsRoute = () => measurementId ? pathname : null;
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
  if (!measurementId || getConsent() !== "granted" || pathname !== window.location.pathname ||
      window[`ga-disable-${measurementId}`] || !window.gtag || (onceKey && sent.has(onceKey))) return;
  try {
    window.gtag("event", name, {
      ...params,
      page_location: window.location.origin + pathname,
      send_to: measurementId,
    });
    if (onceKey) sent.add(onceKey);
  } catch {
    // Analytics must not interrupt user actions.
  }
}

export function trackLotView(auctionSlug: string, lotSlug: string) {
  const lot = lotFromPath(pathname);
  if (!measurementId || getConsent() !== "granted" || pathname !== window.location.pathname ||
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
  if (pathname !== "/cadastro") return;
  const lot = lotRegistrationOrigin(returnTo);
  if (lot) sendEvent("lot_registration_start", { ...lot, placement: "registration_form" },
    `lot_registration_start:${lot.auction_slug}/${lot.lot_slug}`);
}

export function trackEmailSignUp(returnTo: string) {
  if (pathname !== "/cadastro") return;
  sendEvent("sign_up", {
    ...lotRegistrationOrigin(returnTo),
    placement: "registration_form",
    method: "email",
  }, "sign_up");
}

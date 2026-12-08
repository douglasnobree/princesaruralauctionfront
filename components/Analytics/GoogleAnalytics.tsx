"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const consentKey = "prleiloes-analytics-consent";
const publicPages = /^\/(?:leiloes(?:\/[^/]+(?:\/lotes\/[^/]+)?)?|faca-seu-leilao)\/?$/;
const campaignParameters = ["utm_source", "utm_medium", "utm_campaign", "utm_id", "utm_content", "utm_term", "gclid"];
const buttonStyle = "min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-900 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800";

type Consent = "granted" | "denied";
let consentForThisPage: Consent | undefined;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

function subscribeToConsent(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(consentKey, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(consentKey, onChange);
  };
}

function getConsent() {
  if (consentForThisPage) return consentForThisPage;
  try {
    const saved = localStorage.getItem(consentKey);
    return saved === "granted" || saved === "denied" ? saved : "undecided";
  } catch {
    return "undecided";
  }
}

const getServerConsent = () => null;

export function GoogleAnalytics({ measurementId, privacyUrl }: { measurementId: string; privacyUrl: string }) {
  const pathname = usePathname();
  const consent = useSyncExternalStore(subscribeToConsent, getConsent, getServerConsent);
  const [editing, setEditing] = useState(false);
  const preferencesButton = useRef<HTMLButtonElement>(null);
  const configured = useRef(false);
  const previousPath = useRef<string | null>(null);
  const isPublicPage = publicPages.test(pathname);
  const canMeasure = isPublicPage && consent === "granted";
  const showChoices = consent === "undecided" || editing;
  const disableKey = `ga-disable-${measurementId}` as const;

  useEffect(() => {
    window[disableKey] = !canMeasure;
    if (!canMeasure) {
      previousPath.current = null;
      return;
    }
    if (previousPath.current === pathname) return;

    const { origin, search } = window.location;
    const pageUrl = new URL(pathname, origin);
    const currentParams = new URLSearchParams(search);
    for (const name of campaignParameters) {
      const value = currentParams.get(name);
      if (value) pageUrl.searchParams.set(name, value);
    }

    const page = {
      page_location: pageUrl.href,
      page_title: document.title,
      page_referrer: previousPath.current
        ? new URL(previousPath.current, origin).href
        : document.referrer ? new URL(document.referrer).origin : "",
    };
    previousPath.current = pathname;

    window.dataLayer ??= [];
    const gtag = window.gtag ??= function () {
      // gtag.js expects its queued commands as Arguments objects.
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer?.push(arguments);
    };
    if (!configured.current) {
      gtag("consent", "default", {
        analytics_storage: "granted",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      });
      gtag("js", new Date());
      gtag("config", measurementId, {
        ...page,
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      configured.current = true;
    } else {
      gtag("config", measurementId, { ...page, update: true, send_page_view: false });
    }
    gtag("event", "page_view", { ...page, send_to: measurementId });
  }, [canMeasure, disableKey, measurementId, pathname]);

  useEffect(() => {
    if (!canMeasure || !/^\/faca-seu-leilao\/?$/.test(pathname)) return;

    function trackWhatsAppContact(event: MouseEvent) {
      if (event.defaultPrevented || getConsent() !== "granted" || !(event.target instanceof Element)) return;
      const source = event.target.closest("[data-ga-whatsapp-contact]")?.getAttribute("data-ga-whatsapp-contact");
      if (source !== "direct" && source !== "prepared_message") return;

      window.gtag?.("event", "whatsapp_contact_click", {
        contact_source: source,
        page_location: new URL(pathname, window.location.origin).href,
        send_to: measurementId,
      });
    }

    document.addEventListener("click", trackWhatsAppContact);
    return () => document.removeEventListener("click", trackWhatsAppContact);
  }, [canMeasure, measurementId, pathname]);

  function saveConsent(choice: Consent) {
    try {
      localStorage.setItem(consentKey, choice);
      consentForThisPage = undefined;
    } catch {
      consentForThisPage = choice;
    }
    if (choice === "denied") window[disableKey] = true;
    window.dispatchEvent(new Event(consentKey));
    if (editing) preferencesButton.current?.focus();
    setEditing(false);
  }

  if (!isPublicPage || consent === null) return null;

  return (
    <>
      {canMeasure && (
        <Script strategy="afterInteractive" src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`} referrerPolicy="origin" />
      )}
      {consent !== "undecided" && (
        <div className="px-4 py-3 text-center">
          <button ref={preferencesButton} type="button" className={buttonStyle} aria-expanded={showChoices} onClick={() => setEditing(!editing)}>
            Preferências de cookies
          </button>
        </div>
      )}
      {showChoices && (
        <section aria-label="Cookies de análise" className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-lg">
          <p className="text-sm leading-relaxed">
            Com sua permissão, usamos o Google Analytics para medir visitas às páginas de leilões e cliques de contato pelo WhatsApp.{" "}
            <a href={privacyUrl} className="font-semibold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800">Política de privacidade</a>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={buttonStyle} onClick={() => saveConsent("granted")}>Permitir análise</button>
            <button type="button" className={buttonStyle} onClick={() => saveConsent("denied")}>Recusar análise</button>
          </div>
        </section>
      )}
    </>
  );
}

"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type GoogleIdentity = { accounts: { id: { initialize(options: { client_id: string; ux_mode: "redirect"; login_uri: string }): void; renderButton(element: HTMLElement, options: Record<string, string | number>): void } } };
declare global { interface Window { google?: GoogleIdentity } }

export function GoogleLoginButton({
  returnTo = "/",
  variant = "login",
}: {
  returnTo?: string;
  variant?: "login" | "signup";
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const signup = variant === "signup";

  useEffect(() => {
    const container = buttonRef.current;
    const identity = window.google?.accounts.id;
    if (!ready || !clientId || !container || !identity) return;

    identity.initialize({
      client_id: clientId,
      ux_mode: "redirect",
      login_uri: `${window.location.origin}/api/auth/google/callback`,
    });

    let renderedWidth = 0;
    const renderButton = () => {
      const width = Math.min(container.clientWidth, 400);
      if (!width || width === renderedWidth) return;
      renderedWidth = width;
      container.replaceChildren();
      identity.renderButton(container, {
        theme: "outline",
        size: "large",
        text: signup ? "signup_with" : "continue_with",
        logo_alignment: signup ? "center" : "left",
        width: String(width),
        locale: "pt-BR",
        state: returnTo,
      });
    };

    renderButton();
    const observer = new ResizeObserver(renderButton);
    observer.observe(container);
    return () => observer.disconnect();
  }, [clientId, ready, returnTo, signup]);

  if (!clientId) return null;

  return (
    <div className={signup ? "mb-5" : "mt-5 border-t border-gray-200 pt-5"}>
      <Script
        src="https://accounts.google.com/gsi/client"
        onReady={() => setReady(true)}
        onError={() => setFailed(true)}
      />
      <div ref={buttonRef} className={`flex min-h-11 w-full max-w-[400px] items-center justify-center ${signup ? "" : "mx-auto"}`} hidden={failed} />
      {failed ? (
        <p className="text-sm text-red-700" role="alert">Não foi possível carregar o botão do Google.</p>
      ) : signup && (
        <p className="mt-5 flex items-center gap-3 text-sm text-slate-600 before:h-px before:flex-1 before:bg-slate-200 after:h-px after:flex-1 after:bg-slate-200">
          ou preencha seus dados
        </p>
      )}
    </div>
  );
}

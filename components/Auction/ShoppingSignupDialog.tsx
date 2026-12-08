"use client";

import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { trackLotClick } from "@/lib/analytics/lot-events";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const sessionKey = "prleiloes-shopping-signup-dismissed";
const blockingOverlay = '[role="dialog"], [role="alertdialog"], dialog[open], [aria-label="Cookies de análise"]';
let dismissed = false;

function wasDismissed() {
  try {
    return dismissed || sessionStorage.getItem(sessionKey) === "1";
  } catch {
    return dismissed;
  }
}

export function ShoppingSignupDialog({
  lotLabel,
  signupHref,
  whatsappHref,
  buyLink,
}: {
  lotLabel: string;
  signupHref: string;
  whatsappHref: string;
  buyLink: RefObject<HTMLAnchorElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (wasDismissed()) return;

    const observer = new MutationObserver(openWhenClear);

    function openWhenClear() {
      if (document.querySelector(blockingOverlay)) return;
      observer.disconnect();
      if (!wasDismissed()) setOpen(true);
    }

    const timeout = window.setTimeout(() => {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["open", "role", "aria-label"],
      });
      openWhenClear();
    }, 6000);

    return () => {
      window.clearTimeout(timeout);
      observer.disconnect();
    };
  }, []);

  function dismiss() {
    dismissed = true;
    try {
      sessionStorage.setItem(sessionKey, "1");
    } catch {
      // Keep the dismissal in memory when storage is unavailable.
    }
    setOpen(false);
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!nextOpen) dismiss(); }}>
      <DialogContent
        className="overscroll-contain motion-reduce:animate-none!"
        onOpenAutoFocus={() => {
          const active = document.activeElement;
          previousFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = previousFocus.current?.isConnected ? previousFocus.current : buyLink.current;
          target?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>Quer comprar este lote?</DialogTitle>
          <DialogDescription className="leading-6">
            {lotLabel}. Crie seu cadastro para seguir com a compra ou fale com nossa equipe pelo WhatsApp.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-3">
          <Button asChild className="min-h-12">
            <Link href={signupHref} onClick={dismiss}>Criar cadastro</Link>
          </Button>
          <Button asChild variant="outline" className="min-h-12">
            <a href={whatsappHref} target="_blank" rel="noopener noreferrer" onClick={() => { trackLotClick("lot_whatsapp_click", "lot_contact"); dismiss(); }}>
              Falar no WhatsApp
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

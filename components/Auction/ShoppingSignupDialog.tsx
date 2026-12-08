"use client";

import { ArrowRight, MessageCircle, ShoppingBag, X } from "lucide-react";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { trackLotClick } from "@/lib/analytics/lot-events";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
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
        className="gap-0 overscroll-contain rounded-xl border-0 p-0 sm:max-w-md sm:p-0 motion-reduce:animate-none!"
        showCloseButton={false}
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
        <DialogHeader className="gap-0 bg-(--pr-forest) px-5 pt-6 pb-5 text-white sm:px-7 sm:pt-7 sm:pb-6">
          <div className="mb-4 flex size-11 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-primary">
            <ShoppingBag className="size-5" aria-hidden="true" />
          </div>
          <DialogTitle className="pr-8 text-2xl leading-tight font-semibold tracking-tight text-balance">
            Quer comprar este lote?
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-6 text-white/90">
            Crie sua conta para continuar a compra.
          </DialogDescription>
        </DialogHeader>
        <div className="px-5 pt-4 pb-5 sm:px-7 sm:pt-5 sm:pb-6">
          <p className="mb-4 border-b pb-4 text-sm leading-6 font-medium wrap-anywhere">{lotLabel}</p>
          <div className="grid gap-2.5">
            <Button asChild className="min-h-12 w-full font-semibold">
              <Link href={signupHref} onClick={dismiss}>
                Criar minha conta
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" className="min-h-12 w-full shadow-none hover:bg-muted hover:text-foreground">
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  trackLotClick("lot_whatsapp_click", "lot_contact");
                  dismiss();
                }}
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                Falar no WhatsApp
              </a>
            </Button>
          </div>
        </div>
        <DialogClose className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-md text-white/90 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
          <X className="size-5" aria-hidden="true" />
          <span className="sr-only">Fechar</span>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

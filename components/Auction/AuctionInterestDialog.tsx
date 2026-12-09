"use client";

import { useId, useRef, useState, type FormEvent, type ReactElement } from "react";
import { CheckCircle2, Loader2, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { captureLotInterestAction, createAuctionInterestAction } from "@/hooks/actions/auctionInterestActions";
import { trackLotClick } from "@/lib/analytics/lot-events";

export function AuctionInterestDialog({ auctionId, lot, trigger, onSaved }: {
  auctionId: string;
  lot?: { id: string; whatsappUrl: string };
  trigger: ReactElement;
  onSaved?: () => void;
}) {
  const id = useId();
  const lotId = lot?.id;
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<{ message: string; field?: "name" | "phone" }>();
  const successHeading = useRef<HTMLHeadingElement>(null);
  const title = lotId ? "Tenho interesse" : "Novo interessado";

  function changeOpen(next: boolean) {
    if (pending) return;
    if (next) {
      setError(undefined);
      setSaved(false);
      if (lotId) trackLotClick("lot_interest_click", "interest_form");
    }
    setOpen(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    const phone = String(data.get("tel") ?? "").trim();
    const email = String(data.get("email") ?? "").trim();
    const digits = phone.replace(/\D/g, "");
    const normalizedPhone = digits.length <= 11 ? `55${digits}` : digits;
    if (name.length < 2) {
      setError({ message: "Informe seu nome.", field: "name" });
      form.querySelector<HTMLInputElement>('[name="name"]')?.focus();
      return;
    }
    if (!/^\+?[\d\s().-]+$/.test(phone) || !/^55[1-9]{2}[2-9]\d{7,8}$/.test(normalizedPhone)) {
      setError({ message: "Informe um WhatsApp válido com DDD.", field: "phone" });
      form.querySelector<HTMLInputElement>('[name="tel"]')?.focus();
      return;
    }
    setError(undefined);
    setPending(true);
    const contact = { name, phone, ...(email ? { email } : {}) };
    try {
      const result = lotId ? await captureLotInterestAction(auctionId, lotId, contact) : await createAuctionInterestAction(auctionId, contact);
      if (!result.success) {
        setError({ message: result.error || "Não foi possível salvar. Tente novamente." });
        return;
      }
      if (lotId) {
        trackLotClick("generate_lead", "interest_form");
        setSaved(true);
        requestAnimationFrame(() => successHeading.current?.focus());
      } else {
        setOpen(false);
        onSaved?.();
      }
    } catch {
      setError({ message: "Não foi possível salvar. Tente novamente." });
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="overscroll-contain sm:max-w-md" showCloseButton={!pending}>
        <DialogHeader>
          {saved ? <CheckCircle2 className="mb-1 size-8 text-secondary" aria-hidden="true" /> : null}
          <DialogTitle ref={successHeading} tabIndex={-1} className="text-xl leading-tight">
            {saved ? "Recebemos seu interesse!" : title}
          </DialogTitle>
          <DialogDescription>
            {saved ? "Envie uma mensagem à equipe da Princesa para conversar sobre este lote." : lotId ? "Fale com nossa equipe no WhatsApp sobre este lote." : "Cadastre o contato para acompanhar a negociação neste Mercado."}
          </DialogDescription>
        </DialogHeader>
        {saved && lot ? (
          <div className="space-y-2">
            <Button asChild className="h-11 w-full">
              <a href={lot.whatsappUrl} target="_blank" rel="noopener noreferrer" data-ga-lot-whatsapp>
                <MessageCircle aria-hidden="true" />
                Enviar mensagem no WhatsApp
              </a>
            </Button>
            <DialogClose asChild>
              <Button type="button" variant="outline" className="h-11 w-full">Voltar ao lote</Button>
            </DialogClose>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={submit} aria-busy={pending}>
            <fieldset className="space-y-3" disabled={pending}>
              <div className="space-y-1.5">
                <label htmlFor={`${id}-name`} className="text-sm font-medium">Nome</label>
                <Input id={`${id}-name`} className="h-11" name="name" autoComplete="name" required minLength={2} maxLength={120} aria-invalid={error?.field === "name" || undefined} aria-describedby={error?.field === "name" ? `${id}-error` : undefined} onChange={() => { if (error?.field === "name") setError(undefined); }} />
                {error?.field === "name" ? <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error.message}</p> : null}
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${id}-phone`} className="text-sm font-medium">Telefone / WhatsApp</label>
                <Input id={`${id}-phone`} className="h-11" type="tel" name="tel" autoComplete="tel" placeholder="(85) 99999-9999" required maxLength={30} aria-invalid={error?.field === "phone" || undefined} aria-describedby={error?.field === "phone" ? `${id}-error` : undefined} onChange={() => { if (error?.field === "phone") setError(undefined); }} />
                {error?.field === "phone" ? <p id={`${id}-error`} role="alert" className="text-sm text-destructive">{error.message}</p> : null}
              </div>
              <div className="space-y-1.5">
                <label htmlFor={`${id}-email`} className="text-sm font-medium">E-mail <span className="font-normal text-muted-foreground">(opcional)</span></label>
                <Input id={`${id}-email`} className="h-11" type="email" name="email" autoComplete="email" maxLength={254} />
              </div>
            </fieldset>
            {error && !error.field ? <p role="alert" className="text-sm text-destructive">{error.message}</p> : null}
            <Button type="submit" className="h-11 w-full" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {lotId ? "Receber atendimento no WhatsApp" : "Cadastrar interessado"}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { searchAuctionParticipantsAction } from "@/hooks/actions/auctionEngineActions";
import { fromDateTimeLocalBrt, toDateTimeLocalBrt } from "@/lib/auctions/admin-utils";
import { parseManagementAmount } from "@/lib/auctions/management-input";
import type { AuctionParticipantSearchResult, EngineLot } from "@/lib/auctions/engine-types";

export function AuctionDeadlineDialog({ label, title, description, confirmation, defaultEnd, needsDate, disabled, version, onConfirm }: {
  label: string;
  title: string;
  description: string;
  confirmation: string;
  defaultEnd?: string;
  needsDate: boolean;
  disabled: boolean;
  version: string;
  onConfirm: (expectedVersion: string, endsAt?: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [deadline, setDeadline] = useState("");
  const [expectedVersion, setExpectedVersion] = useState(version);
  return <Dialog open={open} onOpenChange={(value) => {
    if (value) {
      setDeadline(toDateTimeLocalBrt(defaultEnd));
      setExpectedVersion(version);
    }
    setOpen(value);
  }}>
    <DialogTrigger asChild><Button type="button" variant="outline" disabled={disabled}>{label}</Button></DialogTrigger>
    <DialogContent>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        const endsAt = needsDate ? fromDateTimeLocalBrt(deadline) : undefined;
        if (disabled || (needsDate && !endsAt)) return;
        setOpen(false);
        onConfirm(expectedVersion, endsAt);
      }}>
        {needsDate ? <label className="block text-sm font-medium" htmlFor={id}>Novo encerramento (horário de Brasília)
          <input id={id} className="admin-field" type="datetime-local" value={deadline} onChange={(event) => setDeadline(event.target.value)} required />
        </label> : null}
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline">Voltar</Button></DialogClose>
          <Button type="submit" disabled={disabled}>{confirmation}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function ReplaceAuctionSaleDialog({ lot, disabled, onConfirm }: {
  lot: EngineLot;
  disabled: boolean;
  onConfirm: (expectedVersion: string, input: { participantId: string; amountCents: string; reason: string }) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AuctionParticipantSearchResult[]>([]);
  const [buyer, setBuyer] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [expectedVersion, setExpectedVersion] = useState(lot.version);
  const [notice, setNotice] = useState("");
  const [searching, startSearch] = useTransition();
  const sold = lot.status === "SOLD";
  const name = (participant: AuctionParticipantSearchResult) => participant.email
    ? `${participant.displayName} · ${participant.email}` : `${participant.displayName} · ${participant.maskedDocument ?? "Cadastro rápido"}`;

  return <Dialog open={open} onOpenChange={(value) => {
    if (value) {
      setQuery(lot.winnerName ?? ""); setResults([]); setBuyer(""); setNotice(""); setReason("");
      setExpectedVersion(lot.version);
      setAmount((Number(lot.winningAmountCents ?? lot.currentPriceCents ?? lot.startingBidCents) / 100).toFixed(2).replace(".", ","));
    }
    setOpen(value);
  }}>
    <DialogTrigger asChild><Button type="button" variant="outline" disabled={disabled}>{sold ? "Corrigir venda" : "Registrar venda"}</Button></DialogTrigger>
    <DialogContent className="max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{sold ? "Corrigir venda" : "Registrar venda"} · Lote {lot.lotNumber}</DialogTitle>
        <DialogDescription>{sold ? "A venda anterior fica no histórico. Pagamentos já registrados continuam vinculados a ela. Confira o comprador e o novo valor antes de salvar." : "Informe o comprador e o valor acertado para registrar a venda do lote."}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        const amountCents = parseManagementAmount(amount);
        if (!buyer || !amountCents || reason.trim().length < 3) {
          setNotice("Selecione o comprador, informe um valor maior que zero e descreva o motivo.");
          return;
        }
        setOpen(false);
        onConfirm(expectedVersion, { participantId: buyer, amountCents, reason: reason.trim() });
      }}>
        <div className="flex gap-2">
          <label className="min-w-0 grow text-sm font-medium" htmlFor={`${id}-search`}>Buscar comprador
            <input id={`${id}-search`} className="admin-field" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nome, e-mail ou documento" />
          </label>
          <Button type="button" className="self-end" variant="outline" disabled={searching || query.trim().length < 2} onClick={() => startSearch(async () => {
            setBuyer(""); setNotice("");
            const result = await searchAuctionParticipantsAction(query.trim());
            setResults(result.data ?? []);
            if (!result.success || !result.data?.length) setNotice(result.error ?? "Nenhum comprador encontrado.");
          })}>{searching ? "Buscando…" : "Buscar"}</Button>
        </div>
        {results.length ? <label className="block text-sm font-medium" htmlFor={`${id}-buyer`}>Comprador
          <select id={`${id}-buyer`} className="admin-field" required value={buyer} onChange={(event) => setBuyer(event.target.value)}>
            <option value="">Selecione o comprador</option>
            {results.map((participant) => <option key={participant.id} value={participant.id}>{name(participant)}</option>)}
          </select>
        </label> : null}
        <label className="block text-sm font-medium" htmlFor={`${id}-amount`}>Valor da venda (R$)
          <input id={`${id}-amount`} className="admin-field" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
        </label>
        <label className="block text-sm font-medium" htmlFor={`${id}-reason`}>Motivo
          <textarea id={`${id}-reason`} className="admin-field" value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} maxLength={500} required />
        </label>
        {notice ? <p role="status" className="text-sm text-destructive">{notice}</p> : null}
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline">Voltar</Button></DialogClose>
          <Button type="submit" disabled={disabled || searching}>Salvar venda</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

"use client";

import { useCallback, useEffect, useId, useState, type FormEvent } from "react";
import { Loader2, MessageCircle, RefreshCw, UserPlus } from "lucide-react";
import { AuctionInterestDialog } from "@/components/Auction/AuctionInterestDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { listAuctionInterestsAction, setAuctionInterestEnabledAction } from "@/hooks/actions/auctionInterestActions";
import { getEngineSnapshotAction, managerLotCommandAction } from "@/hooks/actions/auctionEngineActions";
import { parseManagementAmount } from "@/lib/auctions/management-input";
import type { AuctionInterestParticipant, EngineLot } from "@/lib/auctions/engine-types";
import type { AuctionAdminLot } from "@/types/auction-admin";

function formatPhone(number: string) {
  return number.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, "+55 ($1) $2-$3");
}

export function AuctionMarketInterests({ auctionId, lots }: { auctionId: string; lots: AuctionAdminLot[] }) {
  const [items, setItems] = useState<AuctionInterestParticipant[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [updating, setUpdating] = useState<string>();

  const load = useCallback(async (cursor?: string) => {
    setLoading(true);
    setError("");
    const result = await listAuctionInterestsAction(auctionId, cursor);
    if (result.success && result.data) {
      const page = result.data;
      setItems((current) => cursor ? [...current, ...page.items.filter((item) => !current.some((entry) => entry.id === item.id))] : page.items);
      setNextCursor(page.nextCursor);
    } else setError(result.error || "Não foi possível carregar os interessados.");
    setLoading(false);
  }, [auctionId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function updateEligibility(participant: AuctionInterestParticipant) {
    setUpdating(participant.id);
    const result = await setAuctionInterestEnabledAction(auctionId, participant.id, !participant.enabled);
    if (result.success && result.data) {
      const { enabled } = result.data;
      setItems((current) => current.map((item) => item.id === participant.id ? { ...item, enabled } : item));
      setNotice(enabled ? "Participante habilitado." : "Habilitação do participante desativada.");
    } else setNotice(result.error || "Não foi possível atualizar a habilitação.");
    setUpdating(undefined);
  }

  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5" aria-labelledby="interests-title">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="interests-title" className="font-semibold">Interessados nos lotes</h3>
          <p className="mt-1 text-sm text-muted-foreground">Entre em contato pelo WhatsApp e habilite o participante após validar seus dados.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AuctionInterestDialog auctionId={auctionId} trigger={<Button type="button" className="min-h-10"><UserPlus aria-hidden="true" />Novo interessado</Button>} onSaved={() => { setNotice("Interessado cadastrado."); void load(); }} />
          <Button type="button" variant="outline" className="min-h-10" disabled={loading} onClick={() => void load()}><RefreshCw aria-hidden="true" />Atualizar interessados</Button>
        </div>
      </header>
      <div role="status" className={notice ? "rounded-lg bg-muted px-3 py-2 text-sm" : "sr-only"}>{notice}</div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {loading && items.length === 0 ? <p role="status" className="text-sm text-muted-foreground">Carregando interessados…</p> : null}
      {!loading && !error && items.length === 0 ? <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">Os contatos enviados nas páginas dos lotes aparecerão aqui.</p> : null}
      {items.length ? <ul aria-busy={loading} className="divide-y rounded-lg border">
        {items.map((item) => (
          <li key={item.id} className="grid gap-3 p-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-start">
            <div className="min-w-0 space-y-1">
              <p className="break-words font-semibold">{item.name}</p>
              <p className="text-sm tabular-nums text-muted-foreground">{formatPhone(item.phone)}</p>
              {item.email ? <p className="break-words text-sm text-muted-foreground">{item.email}</p> : null}
              <p className={`mt-2 w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${item.enabled ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{item.enabled ? "Habilitado" : "Não habilitado"}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-muted-foreground">Lotes de interesse</p>
              {item.lots.length ? <ul className="mt-1 space-y-1 text-sm">{item.lots.map((lot) => <li key={lot.id}>Lote {String(lot.number).padStart(2, "0")} · {lot.title}</li>)}</ul> : <p className="mt-1 text-sm text-muted-foreground">Cadastro manual</p>}
            </div>
            <div className="flex flex-wrap gap-2 xl:max-w-72">
              <Button asChild size="sm" variant="secondary" className="min-h-10">
                <a href={`https://wa.me/${item.phone}`} target="_blank" rel="noopener noreferrer" aria-label={`Abrir WhatsApp de ${item.name}`}><MessageCircle aria-hidden="true" />Abrir WhatsApp</a>
              </Button>
              <Button type="button" size="sm" variant="outline" className="min-h-10" disabled={Boolean(updating) || loading} onClick={() => void updateEligibility(item)}>
                {updating === item.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {item.enabled ? "Desabilitar" : "Habilitar"}
              </Button>
              <RecordMarketSaleDialog auctionId={auctionId} participant={item} lots={lots} onSaved={() => setNotice("Venda registrada. O lote foi marcado como Vendido na vitrine.")} />
            </div>
          </li>
        ))}
      </ul> : null}
      {nextCursor ? <Button type="button" variant="outline" disabled={loading} onClick={() => void load(nextCursor)}>Carregar mais interessados</Button> : null}
    </section>
  );
}

function RecordMarketSaleDialog({ auctionId, participant, lots, onSaved }: {
  auctionId: string;
  participant: AuctionInterestParticipant;
  lots: AuctionAdminLot[];
  onSaved: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<EngineLot[]>([]);
  const [lotId, setLotId] = useState("");
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  function selectLot(lot: EngineLot | undefined) {
    setLotId(lot?.externalId ?? "");
    setAmount(lot ? (Number(lot.fixedPriceCents ?? lot.startingBidCents) / 100).toFixed(2).replace(".", ",") : "");
  }

  async function load() {
    setLoading(true);
    setError("");
    setOptions([]);
    selectLot(undefined);
    try {
      const result = await getEngineSnapshotAction(auctionId);
      if (!result.success || !result.data) {
        setError(result.error || "Não foi possível carregar os lotes do Mercado.");
        return;
      }
      const catalogLots = new Set(lots.map((lot) => lot.id));
      const available = result.data.lots.filter((lot) => catalogLots.has(lot.externalId) && ["OPEN", "UNSOLD"].includes(lot.status));
      setOptions(available);
      const matching = available.filter((lot) => participant.lots.some((interest) => interest.id === lot.externalId));
      if (matching.length === 1) selectLot(matching[0]);
    } catch {
      setError("Não foi possível carregar os lotes do Mercado.");
    } finally {
      setLoading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const lot = options.find((item) => item.externalId === lotId);
    const amountCents = parseManagementAmount(amount);
    if (!lot || !amountCents || Number(amountCents) > 2147483647) {
      setError("Selecione o lote e informe um valor de venda válido.");
      return;
    }
    setError("");
    setPending(true);
    try {
      const result = await managerLotCommandAction(auctionId, lot.externalId, "record-sale", lot.version, { participantId: `interest:${participant.id}`, amountCents });
      if (!result.success) {
        setError(result.error || "Não foi possível registrar a venda. Tente novamente.");
        return;
      }
      setOpen(false);
      onSaved();
    } catch {
      setError("Não foi possível registrar a venda. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) { setOpen(next); if (next && !loading) void load(); } }}>
      <DialogTrigger asChild><Button type="button" size="sm" variant="outline" className="min-h-10">Registrar venda</Button></DialogTrigger>
      <DialogContent className="overscroll-contain" showCloseButton={!pending}>
        <DialogHeader><DialogTitle>Registrar venda</DialogTitle><DialogDescription>Vincule o lote a {participant.name} e informe o valor combinado. Ao salvar, o lote fica Vendido na vitrine.</DialogDescription></DialogHeader>
        {loading ? <p role="status" className="text-sm text-muted-foreground">Carregando lotes…</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {!loading && !error && !options.length ? <p className="text-sm text-muted-foreground">Nenhum lote disponível para registrar uma venda.</p> : null}
        {options.length ? <form className="space-y-4" onSubmit={submit} aria-busy={pending}>
          <fieldset className="space-y-3" disabled={pending}>
            <div>
              <label htmlFor={`${id}-lot`} className="block text-sm font-medium">Lote</label>
              <select id={`${id}-lot`} className="admin-field" value={lotId} onChange={(event) => selectLot(options.find((item) => item.externalId === event.target.value))} required>
                <option value="">Selecione o lote</option>
                {options.map((lot) => <option key={lot.externalId} value={lot.externalId}>Lote {String(lot.lotNumber).padStart(2, "0")} · {lot.title}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-amount`} className="block text-sm font-medium">Valor da venda (R$)</label>
              <input id={`${id}-amount`} className="admin-field" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} required />
            </div>
          </fieldset>
          <DialogFooter>
            <DialogClose asChild><Button type="button" variant="outline" disabled={pending}>Voltar</Button></DialogClose>
            <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Salvar venda</Button>
          </DialogFooter>
        </form> : null}
        {error && !loading && !pending ? <Button type="button" variant="outline" onClick={() => void load()}>Atualizar lotes</Button> : null}
      </DialogContent>
    </Dialog>
  );
}

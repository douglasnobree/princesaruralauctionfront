"use client";

import {
  ArrowLeft,
  LockKeyhole,
  Radio,
  Save,
  ShoppingBasket,
  TimerReset,
  WandSparkles,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  createAuctionAction,
  updateAuctionAction,
  saveAuctionBannerAction,
  uploadAuctionCoverImageAction,
} from "@/hooks/actions/auctionActions";
import {
  fromDateTimeLocalBrt,
  calculatePauseHours,
  toDateTimeLocalBrt,
} from "@/lib/auctions/admin-utils";
import { slugifyAuction } from "@/lib/auctions/form-mappers";
import type { AuctionAdmin, AuctionInput } from "@/types/auction-admin";
import type { AuctionCapabilities } from "@/components/Management/capabilities";

import { AuctionBannerField } from "./AuctionBannerField";

type FormState = {
  title: string;
  slug: string;
  category: "ANIMAL" | "MACHINE";
  mode: "TIMED" | "LIVE" | "SHOPPING";
  description: string;
  regulationText: string;
  paymentText: string;
  deliveryText: string;
  defaultStartingBidReais: string;
  startsAt: string;
  endsAt: string;
  preBidStartsAt: string;
  preBidEndsAt: string;
  pauseHours: string;
  incrementReais: string;
  secondaryIncrementReais: string;
  extensionMinutes: string;
  plannedLotCount: string;
};

const emptyState: FormState = {
  title: "",
  slug: "",
  category: "ANIMAL",
  mode: "LIVE",
  description: "",
  regulationText: "",
  paymentText: "",
  deliveryText: "",
  defaultStartingBidReais: "",
  startsAt: "",
  endsAt: "",
  preBidStartsAt: "",
  preBidEndsAt: "",
  pauseHours: "",
  incrementReais: "",
  secondaryIncrementReais: "",
  extensionMinutes: "",
  plannedLotCount: "",
};

const modeDetails = {
  TIMED: {
    shortTitle: "Shopping",
    description: "Disputa por lances com encerramento do leilão herdado pelos lotes.",
    icon: TimerReset,
    badge: "Tempo determinado",
  },
  LIVE: {
    shortTitle: "Ao vivo",
    description: "Pré-leilões antes da abertura. Disputa com transmissão.",
    icon: Radio,
    badge: "Transmissão obrigatória",
  },
  SHOPPING: {
    shortTitle: "Mercado",
    description: "Preço fixo; a primeira compra de usuário habilitado marca o lote como vendido.",
    icon: ShoppingBasket,
    badge: "Equipe combina o pagamento",
  },
} as const;

function cents(value?: number | null) {
  return value == null ? "" : String(value / 100).replace(".", ",");
}

function parseCents(value: string) {
  const normalized = value.trim().replace(/\./g, "").replace(",", ".");
  if (!normalized || !/^\d+(\.\d{1,2})?$/.test(normalized)) return undefined;
  return Math.round(Number(normalized) * 100);
}

function getInitialState(initialData?: AuctionAdmin): FormState {
  return initialData
    ? {
        title: initialData.title,
        slug: initialData.slug,
        category: initialData.category ?? "ANIMAL",
        mode: initialData.mode,
        description: initialData.description ?? "",
        regulationText: initialData.regulationText ?? "",
        paymentText: initialData.paymentText ?? "",
        deliveryText: initialData.deliveryText ?? "",
        defaultStartingBidReais: cents(initialData.defaultStartingBidCents),
        startsAt: toDateTimeLocalBrt(initialData.startsAt),
        endsAt: toDateTimeLocalBrt(initialData.endsAt),
        preBidStartsAt: toDateTimeLocalBrt(initialData.preBidStartsAt),
        preBidEndsAt: toDateTimeLocalBrt(initialData.preBidEndsAt),
        pauseHours:
          initialData.pauseHours == null
            ? String(calculatePauseHours(initialData.startsAt, initialData.preBidEndsAt) ?? "")
            : String(initialData.pauseHours),
        incrementReais: cents(initialData.incrementCents),
        secondaryIncrementReais: cents(initialData.secondaryIncrementCents),
        extensionMinutes:
          initialData.extensionMinutes == null
            ? ""
            : String(initialData.extensionMinutes),
        plannedLotCount: String(initialData.plannedLotCount || ""),
      }
    : emptyState;
}

export function AuctionForm({
  initialData,
  capabilities,
}: {
  initialData?: AuctionAdmin;
  capabilities: AuctionCapabilities;
}) {
  const router = useRouter();
  const savedId = useRef(initialData?.id);
  const formRef = useRef<HTMLFormElement>(null);
  const isEditing = Boolean(initialData);
  const hasSavedPreBidSchedule = Boolean(
    isEditing &&
    initialData?.mode !== "SHOPPING" &&
    (initialData?.preBidStartsAt || initialData?.preBidEndsAt),
  );
  const canSave = isEditing ? capabilities.canEdit : capabilities.canCreate;
  const lifecycleEditBlock = Boolean(
    isEditing && initialData?.availableActions?.reasons.edit,
  );
  const [form, setForm] = useState<FormState>(() => getInitialState(initialData));
  const [banners, setBanners] = useState<Partial<Record<"desktop" | "mobile", File | null>>>({});
  const [bannerUrls, setBannerUrls] = useState({ desktop: initialData?.desktopBannerUrl, mobile: initialData?.mobileBannerUrl });
  const [poster, setPoster] = useState<File | null>();
  const [posterUrl, setPosterUrl] = useState(initialData?.coverImageUrl ?? initialData?.coverImage);
  const [notice, setNotice] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const hasPreBidSchedule = form.mode === "LIVE" || hasSavedPreBidSchedule;
  const startFieldId = form.mode === "SHOPPING" || !hasPreBidSchedule ? "auction-starts-shopping" : "auction-starts-main";
  const endFieldId = form.mode === "SHOPPING" ? "auction-ends" : "auction-ends-timed";

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    if (invalidField) {
      setInvalidField(null);
      setNotice(null);
    }
    setForm((current) => ({ ...current, [key]: value }));
  }

  function showFieldError(id: string, message: string) {
    setInvalidField(id);
    setNotice(message);
    const field = formRef.current?.querySelector<HTMLInputElement>(`#${id}`);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center", behavior: "instant" });
  }

  function fieldErrorProps(id: string, helpId?: string) {
    const invalid = invalidField === id;
    return {
      "aria-invalid": invalid || undefined,
      "aria-describedby": [helpId, invalid ? "auction-form-notice" : null].filter(Boolean).join(" ") || undefined,
    };
  }

  function fieldError(id: string) {
    return invalidField === id ? notice : null;
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) {
      setNotice(
        lifecycleEditBlock
          ? initialData?.availableActions?.reasons.edit?.message ||
              "O leilão não pode mais ser alterado neste estágio."
          : "Seu perfil não possui permissão para salvar este leilão.",
      );
      return;
    }
    if (!form.title.trim()) {
      showFieldError("auction-title", "Informe o título do leilão.");
      return;
    }
    if (!form.startsAt) {
      showFieldError(startFieldId, "Informe a data e o horário de abertura.");
      return;
    }

    const defaultStartingBidCents = parseCents(form.defaultStartingBidReais);
    if (form.defaultStartingBidReais.trim() &&
        (defaultStartingBidCents === undefined || defaultStartingBidCents > 2147483647)) {
      setNotice("Informe um valor padrão válido em reais.");
      return;
    }
    const startsAt = fromDateTimeLocalBrt(form.startsAt) ?? "";
    const startInstant = new Date(startsAt);
    const endsAt = fromDateTimeLocalBrt(form.endsAt);
    if (form.mode === "SHOPPING" || form.mode === "TIMED") {
      if (!endsAt || new Date(endsAt) <= startInstant) {
        showFieldError(endFieldId, "Informe um encerramento posterior ao início.");
        return;
      }
    }
    if (form.mode !== "SHOPPING" && hasPreBidSchedule && (form.preBidStartsAt || form.pauseHours || form.preBidEndsAt)) {
      const pauseHours = Number(form.pauseHours);
      const preBidStartsAt = fromDateTimeLocalBrt(form.preBidStartsAt);
      if (!preBidStartsAt || !Number.isInteger(pauseHours) || pauseHours < 1) {
        setNotice("Para configurar os pré-leilões, informe o início da janela e a pausa inteira.");
        return;
      }
      const preBidEndsAt = new Date(startInstant.getTime() - pauseHours * 3600000);
      if (new Date(preBidStartsAt) >= preBidEndsAt) {
        setNotice("O início do pré-leilão deve ser anterior ao fim calculado da janela.");
        return;
      }
    }

    startTransition(async () => {
      const input: AuctionInput = {
        title: form.title.trim(),
        slug: form.slug.trim() || slugifyAuction(form.title),
        category: form.category,
        mode: form.mode,
        description: form.description.trim() || undefined,
        regulationText: form.regulationText.trim() || undefined,
        paymentText: form.paymentText.trim() || undefined,
        deliveryText: form.deliveryText.trim(),
        defaultStartingBidCents: defaultStartingBidCents ?? null,
        startsAt,
        ...(form.mode === "TIMED" ? { endsAt } : {}),
        ...(form.mode === "SHOPPING"
          ? { endsAt }
          : {
              ...(hasPreBidSchedule && (form.preBidStartsAt || form.pauseHours || form.preBidEndsAt)
                ? {
              preBidStartsAt: fromDateTimeLocalBrt(form.preBidStartsAt) ?? undefined,
              pauseHours: Number(form.pauseHours),
                  }
                : {}),
              incrementCents: parseCents(form.incrementReais),
              secondaryIncrementCents: form.secondaryIncrementReais
                ? parseCents(form.secondaryIncrementReais) ?? null
                : null,
              extensionMinutes: form.extensionMinutes
                ? Number(form.extensionMinutes)
                : undefined,
            }),
        plannedLotCount: form.plannedLotCount
          ? Number(form.plannedLotCount)
          : undefined,
      };
      if (poster === null && savedId.current) input.coverImage = "";
      const result = savedId.current
        ? await updateAuctionAction(savedId.current, input)
        : await createAuctionAction(input);
      if (!result.success || !result.data) {
        setNotice(result.error || "Não foi possível salvar os dados.");
        return;
      }
      savedId.current = result.data.id;
      if (poster) {
        const uploaded = await uploadAuctionCoverImageAction(result.data.id, poster);
        if (!uploaded.success || !uploaded.data) {
          setNotice(`Dados salvos, mas o cartaz não foi salvo. ${uploaded.error || "Salve novamente para tentar concluir."}`);
          return;
        }
        setPosterUrl(uploaded.data.coverImageUrl ?? uploaded.data.coverImage);
        setPoster(undefined);
      } else if (poster === null) {
        setPosterUrl(null);
        setPoster(undefined);
      }
      for (const device of ["desktop", "mobile"] as const) {
        if (banners[device] === undefined) continue;
        const bannerResult = await saveAuctionBannerAction(result.data.id, device, banners[device] ?? null);
        if (!bannerResult.success) {
          setNotice(`Dados salvos, mas o banner ${device === "mobile" ? "para celular" : "para desktop"} não foi salvo: ${bannerResult.error} Salve novamente para tentar concluir.`);
          return;
        }
        setBannerUrls((current) => ({ ...current, [device]: device === "mobile" ? bannerResult.data?.mobileBannerUrl : bannerResult.data?.desktopBannerUrl }));
        setBanners((current) => { const next = { ...current }; delete next[device]; return next; });
      }
      setNotice(initialData ? "Alterações salvas." : "Rascunho criado.");
      if (!initialData) {
        router.replace(`/admin/leiloes/${result.data.id}?aba=lotes`);
      } else {
        router.refresh();
      }
    });
  }

  const fieldDisabled = isPending || !canSave;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href={initialData ? `/admin/leiloes/${initialData.id}?aba=resumo` : "/admin/leiloes"}
          className="inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.96]"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Voltar
        </Link>
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {isEditing ? "Editar leilão" : "Novo leilão"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isEditing ? "Atualize os dados do leilão." : "Crie o rascunho. Complete os dados depois."}
          </p>
        </div>
      </div>

      {!canSave ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status"><span className="font-semibold">Edição bloqueada.</span> {lifecycleEditBlock ? initialData?.availableActions?.reasons.edit?.message || "O leilão não pode mais ser alterado neste estágio." : "Seu perfil pode consultar esta área, mas não possui permissão para salvar alterações."}</p> : null}
      <form ref={formRef} onSubmit={submit} noValidate className="space-y-5">
        <section className="rounded-xl border bg-card" aria-labelledby="auction-basic-title">
          <div className="border-b px-5 py-4"><h2 id="auction-basic-title" className="font-semibold">Dados básicos</h2></div>
          <div className="grid gap-5 p-5 md:grid-cols-2">
            <Field label="Título" id="auction-title" required error={fieldError("auction-title")}><input id="auction-title" value={form.title} onChange={(event) => update("title", event.target.value)} required disabled={fieldDisabled} autoFocus={!isEditing} {...fieldErrorProps("auction-title")} className="management-field" /></Field>
            <Field label="Categoria" id="auction-category" required><select id="auction-category" value={form.category} onChange={(event) => update("category", event.target.value as FormState["category"])} required disabled={fieldDisabled} className="management-field"><option value="ANIMAL">Animais</option><option value="MACHINE">Máquinas</option></select></Field>
            <Field label="Slug público" id="auction-slug"><div className="flex gap-2"><input id="auction-slug" value={form.slug} onChange={(event) => update("slug", event.target.value)} disabled={fieldDisabled} className="management-field min-w-0 flex-1" /><button type="button" onClick={() => update("slug", slugifyAuction(form.title))} disabled={fieldDisabled} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-md border px-3 text-xs font-semibold text-primary outline-none transition-[background-color,scale] duration-150 hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.96] disabled:opacity-50"><WandSparkles className="size-3.5" aria-hidden="true" />Gerar</button></div></Field>
            <div className="rounded-lg bg-muted/40 p-3 text-sm md:col-span-2"><p className="font-medium">Endereço público</p><p className="mt-1 break-all text-xs text-muted-foreground">/{form.slug || "seu-leilao"}</p></div>
            <div className="space-y-3 text-sm font-medium md:col-span-2"><span>Formato dos lances</span><div className="grid gap-3 lg:grid-cols-3">{(Object.keys(modeDetails) as Array<keyof typeof modeDetails>).map((mode) => { const detail = modeDetails[mode]; const Icon = detail.icon; const selected = form.mode === mode; return <button key={mode} type="button" className={`rounded-xl border p-4 text-left outline-none transition-[background-color,border-color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] ${selected ? "border-secondary bg-secondary/5" : "bg-background hover:border-secondary/50"}`} onClick={() => update("mode", mode)} disabled={fieldDisabled} aria-pressed={selected}><span className={`flex size-9 items-center justify-center rounded-lg ${selected ? "bg-secondary text-secondary-foreground" : "bg-muted text-muted-foreground"}`}><Icon className="size-4" aria-hidden="true" /></span><span className="mt-3 block font-semibold">{detail.shortTitle}</span><span className="mt-1 block text-xs font-normal leading-5 text-muted-foreground">{detail.description}</span><span className={`mt-3 inline-flex rounded-full px-2 py-1 text-[11px] font-semibold ${selected ? "bg-secondary/15 text-secondary" : "bg-muted text-muted-foreground"}`}>{detail.badge}</span></button>; })}</div></div>
          </div>
        </section>

        <section className="rounded-xl border bg-card">
              <div className="border-b px-5 py-4">
                <h2 className="font-semibold">Agenda e regras</h2>
                <p className="mt-1 text-sm text-muted-foreground">Os horários são interpretados no horário de Brasília.</p>
              </div>
              <div className="grid gap-5 p-5 md:grid-cols-2 lg:grid-cols-3">
                {form.mode === "SHOPPING" ? (
                  <>
                    <Field label="Início do Mercado" id="auction-starts-shopping" required error={fieldError(startFieldId)}>
                      <input id="auction-starts-shopping" type="datetime-local" value={form.startsAt} onChange={(event) => update("startsAt", event.target.value)} required disabled={fieldDisabled} {...fieldErrorProps(startFieldId)} className="management-field" />
                    </Field>
                    <Field label="Fim do Mercado" id="auction-ends" required error={fieldError(endFieldId)}>
                      <input id="auction-ends" type="datetime-local" value={form.endsAt} onChange={(event) => update("endsAt", event.target.value)} required disabled={fieldDisabled} {...fieldErrorProps(endFieldId)} className="management-field" />
                    </Field>
                    <p className="rounded-lg bg-muted/50 p-3 text-xs font-normal leading-5 text-muted-foreground lg:col-span-3">O lote é marcado como vendido quando um participante habilitado compra. A equipe entra em contato para combinar o pagamento.</p>
                  </>
                ) : form.mode === "TIMED" && !hasSavedPreBidSchedule ? (
                  <>
                    <Field label="Abertura do Shopping" id="auction-starts-shopping" required error={fieldError(startFieldId)}>
                      <input id="auction-starts-shopping" type="datetime-local" value={form.startsAt} onChange={(event) => update("startsAt", event.target.value)} required disabled={fieldDisabled} {...fieldErrorProps(startFieldId)} className="management-field" />
                    </Field>
                  </>
                ) : (
                  <>
                    <Field label="Início do pré-leilão (opcional)" id="auction-pre-start" required={form.mode === "TIMED" && hasSavedPreBidSchedule}>
                      <input id="auction-pre-start" type="datetime-local" value={form.preBidStartsAt} onChange={(event) => update("preBidStartsAt", event.target.value)} required={form.mode === "TIMED" && hasSavedPreBidSchedule} disabled={fieldDisabled} className="management-field" />
                    </Field>
                    <Field label="Abertura do leilão" id="auction-starts-main" required error={fieldError(startFieldId)}>
                      <input id="auction-starts-main" type="datetime-local" value={form.startsAt} onChange={(event) => update("startsAt", event.target.value)} required disabled={fieldDisabled} {...fieldErrorProps(startFieldId)} className="management-field" />
                    </Field>
                    <Field label="Pausa após o pré-leilão (horas)" id="auction-pause-hours" required={form.mode === "TIMED" && hasSavedPreBidSchedule}>
                      <input id="auction-pause-hours" type="number" min="1" step="1" value={form.pauseHours} onChange={(event) => update("pauseHours", event.target.value)} required={form.mode === "TIMED" && hasSavedPreBidSchedule} disabled={fieldDisabled} className="management-field" />
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">Opcional. O fim da janela é calculado pelo backend a partir da abertura.</span>
                    </Field>
                    {form.mode === "TIMED" && hasSavedPreBidSchedule ? <p className="rounded-lg bg-muted/50 p-3 text-xs font-normal leading-5 text-muted-foreground lg:col-span-3">Este leilão já possui uma janela antiga de pré-leilão. Ela será preservada para não alterar o calendário existente.</p> : null}
                  </>
                )}
                {form.mode === "TIMED" ? <>
                  <Field label="Encerramento do leilão" id="auction-ends-timed" required error={fieldError(endFieldId)}>
                    <input id="auction-ends-timed" type="datetime-local" value={form.endsAt} onChange={(event) => update("endsAt", event.target.value)} required disabled={fieldDisabled} {...fieldErrorProps(endFieldId, "auction-ends-timed-help")} className="management-field" />
                  </Field>
                  <p id="auction-ends-timed-help" className="rounded-lg bg-muted/50 p-3 text-xs font-normal leading-5 text-muted-foreground md:col-span-2 lg:col-span-3">Os lotes herdam o horário de encerramento do leilão. Você pode definir um horário diferente ao editar cada lote na lista de lotes.</p>
                </> : null}
                {form.mode !== "SHOPPING" ? (
                  <>
                    <Field label="Incremento padrão" id="auction-increment">
                      <input id="auction-increment" value={form.incrementReais} onChange={(event) => update("incrementReais", event.target.value)} inputMode="decimal" placeholder="1.000,00" disabled={fieldDisabled} className="management-field" />
                    </Field>
                    <Field label="Incremento alternativo" id="auction-secondary">
                      <input id="auction-secondary" value={form.secondaryIncrementReais} onChange={(event) => update("secondaryIncrementReais", event.target.value)} inputMode="decimal" placeholder="Opcional" disabled={fieldDisabled} className="management-field" />
                      <span className="mt-1 block text-xs font-normal text-muted-foreground">Deixe vazio para usar apenas o padrão.</span>
                    </Field>
                    <Field label="Prorrogação (minutos)" id="auction-extension">
                      <input id="auction-extension" value={form.extensionMinutes} onChange={(event) => update("extensionMinutes", event.target.value)} type="number" min="0" max="120" disabled={fieldDisabled} className="management-field" />
                    </Field>
                  </>
                ) : null}
                <Field label="Lotes planejados" id="auction-planned-lots">
                  <input id="auction-planned-lots" value={form.plannedLotCount} onChange={(event) => update("plannedLotCount", event.target.value)} type="number" min="0" disabled={fieldDisabled} className="management-field" />
                </Field>
              </div>
        </section>

        <details className="group rounded-xl border bg-card" open={isEditing}>
          <summary className="cursor-pointer list-none px-5 py-4 font-semibold outline-none [&::-webkit-details-marker]:hidden focus-visible:ring-2 focus-visible:ring-ring">Descrição e informações comerciais <span className="float-right text-xs font-normal text-muted-foreground group-open:hidden">Abrir</span><span className="float-right hidden text-xs font-normal text-muted-foreground group-open:inline">Recolher</span></summary>
          <div className="space-y-5 border-t p-5">
            <Field label="Descrição do leilão" id="auction-description"><textarea id="auction-description" value={form.description} onChange={(event) => update("description", event.target.value)} disabled={fieldDisabled} rows={4} className="management-field h-auto py-2" /></Field>
            <section className="rounded-xl border bg-background"><div className="border-b px-5 py-4"><h2 className="font-semibold">Informações comerciais</h2></div><div className="grid gap-5 p-5 md:grid-cols-2"><Field label="Regulamento" id="auction-regulation"><textarea id="auction-regulation" value={form.regulationText} onChange={(event) => update("regulationText", event.target.value)} disabled={fieldDisabled} rows={5} className="management-field h-auto py-2" /></Field><div className="grid gap-5 sm:grid-cols-2 md:col-span-2"><Field label="Pagamento" id="auction-payment"><textarea id="auction-payment" value={form.paymentText} onChange={(event) => update("paymentText", event.target.value)} disabled={fieldDisabled} rows={4} className="management-field h-auto py-2" /></Field><Field label="Frete e entrega padrão" id="auction-delivery"><textarea id="auction-delivery" value={form.deliveryText} onChange={(event) => update("deliveryText", event.target.value)} disabled={fieldDisabled} rows={4} className="management-field h-auto py-2" /></Field></div></div></section>
          </div>
        </details>

        <section className="rounded-xl border bg-card p-5" aria-labelledby="auction-lot-defaults-title">
          <h2 id="auction-lot-defaults-title" className="font-semibold">Valor padrão dos novos lotes</h2>
          <div className="mt-3 max-w-sm">
            <Field id="auction-default-starting-bid" label={form.mode === "SHOPPING" ? "Preço fixo padrão (R$)" : "Lance inicial padrão (R$)"}>
              <input id="auction-default-starting-bid" inputMode="decimal" aria-describedby="auction-default-starting-bid-help" className="management-field" value={form.defaultStartingBidReais} onChange={(event) => update("defaultStartingBidReais", event.target.value)} disabled={fieldDisabled} />
            </Field>
            <p id="auction-default-starting-bid-help" className="mt-2 text-xs text-muted-foreground">Usado quando o valor do novo lote é deixado em branco.</p>
          </div>
        </section>

        <section className="rounded-xl border bg-card p-5" aria-labelledby="auction-banners-title">
          <h2 id="auction-banners-title" className="font-semibold">Banners da página do leilão</h2>
          <p className="mt-1 text-sm text-muted-foreground">Os banners aparecem no topo da página. O cartaz identifica o leilão na agenda.</p>
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            {(["desktop", "mobile"] as const).map((device) => <AuctionBannerField key={device} device={device} savedUrl={bannerUrls[device]} value={banners[device]} disabled={fieldDisabled} onChange={(file) => setBanners((current) => ({ ...current, [device]: file }))} />)}
            <AuctionBannerField device="poster" savedUrl={posterUrl} value={poster} disabled={fieldDisabled} onChange={setPoster} />
          </div>
        </section>

        <div className="sticky bottom-4 z-10 rounded-xl border bg-background/95 p-3 shadow-lg backdrop-blur">
          {notice && !invalidField ? <p className="mb-2 text-sm text-foreground" role="status">{notice}</p> : null}
          <div className="flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center"><span className="inline-flex items-center gap-2 text-xs text-muted-foreground">{!canSave ? <><LockKeyhole className="size-4" aria-hidden="true" />Edição bloqueada</> : <><span className="text-destructive">*</span> Campos obrigatórios · {isEditing ? "Atualize e salve quando necessário" : "Rascunho ainda não criado"}</>}</span><button type="submit" disabled={fieldDisabled} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground outline-none transition-[background-color,scale] duration-150 hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.96] disabled:opacity-50 sm:min-w-44"><Save className="size-4" aria-hidden="true" />{isPending ? "Salvando dados…" : isEditing ? "Salvar alterações" : "Criar rascunho"}</button></div>
        </div>
      </form>
    </div>
  );
}

function Field({ label, id, required = false, error, children }: { label: string; id: string; required?: boolean; error?: string | null; children: React.ReactNode }) {
  return <div className="min-w-0 space-y-2">
    <label htmlFor={id} className="block space-y-2 text-sm font-medium">{label}{required ? <span className="ml-1 text-destructive" aria-hidden="true">*</span> : null}{children}</label>
    {error ? <p id="auction-form-notice" role="status" className="text-sm text-destructive">{error}</p> : null}
  </div>;
}

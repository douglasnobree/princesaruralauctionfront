import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/Management/AccessDenied";
import { DeleteAuctionButton } from "@/components/Management/DeleteAuctionButton";
import { permissionsToAuctionCapabilities } from "@/components/Management/capabilities";
import { getDeletedAuctionsAction } from "@/hooks/actions/auctionActions";
import { getAuctionManagementAccess } from "@/lib/permissions/server/auction-access";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Leilões excluídos" };

export default async function DeletedAuctionsPage({ searchParams }: {
  searchParams: Promise<{ q?: string; cursor?: string }>;
}) {
  const { session, permissions } = await getAuctionManagementAccess();
  if (!permissionsToAuctionCapabilities(permissions, session.user.accountType).canDelete) {
    return <AccessDenied message="Seu perfil não possui permissão para excluir leilões." />;
  }
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.slice(0, 120).trim() : "";
  const cursor = typeof params.cursor === "string" ? params.cursor : undefined;
  const result = await getDeletedAuctionsAction(query, cursor);
  const nextQuery = result.data?.nextCursor
    ? new URLSearchParams({ q: query, cursor: result.data.nextCursor })
    : null;

  return (
    <section className="space-y-5">
      <Link href="/admin/leiloes" className="inline-flex min-h-11 items-center text-sm font-semibold text-secondary hover:underline">Voltar para leilões</Link>
      <div>
        <h1 className="text-2xl font-bold">Leilões excluídos</h1>
        <p className="mt-1 text-sm text-muted-foreground">A exclusão definitiva libera o endereço público (slug) para reutilização.</p>
      </div>
      <form action="/admin/leiloes/excluidos" className="flex flex-wrap items-end gap-2">
        <label className="grid flex-1 gap-1 text-sm font-medium sm:max-w-sm">
          Slug do leilão
          <input name="q" defaultValue={query} maxLength={120} className="management-field" />
        </label>
        <button className="min-h-10 rounded-md border bg-background px-4 text-sm font-semibold hover:bg-muted">Buscar</button>
      </form>
      {!result.success ? <p role="alert" className="text-sm text-destructive">{result.error}</p> : null}
      {result.data?.items.length ? (
        <ul className="divide-y rounded-lg border bg-card">
          {result.data.items.map((auction) => (
            <li key={auction.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="break-words font-semibold">{auction.title}</p>
                <p className="break-words text-sm text-muted-foreground">/{auction.slug}</p>
              </div>
              <DeleteAuctionButton auction={auction} />
            </li>
          ))}
        </ul>
      ) : result.success ? <p className="text-sm text-muted-foreground">Nenhum leilão excluído nesta página.</p> : null}
      <nav aria-label="Paginação de leilões excluídos" className="flex flex-wrap gap-4 text-sm font-semibold text-secondary">
        {cursor ? <Link href={`/admin/leiloes/excluidos?${new URLSearchParams({ q: query })}`} className="hover:underline">Primeira página</Link> : null}
        {nextQuery ? <Link href={`/admin/leiloes/excluidos?${nextQuery}`} className="hover:underline">Próxima página</Link> : null}
      </nav>
    </section>
  );
}

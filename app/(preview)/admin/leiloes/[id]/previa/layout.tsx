import type { Metadata } from "next";
import Link from "next/link";
import { getDraftAuctionPreview } from "@/lib/auctions/draft-preview";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Prévia pública", robots: { index: false, follow: false } };

export default async function AuctionPreviewLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await getDraftAuctionPreview(id);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm sm:px-6">
        <span><strong>Prévia pública</strong> · Rascunho, visível para a equipe de gestão.</span>
        <Link href={`/admin/leiloes/${encodeURIComponent(id)}`} className="inline-flex min-h-11 items-center font-semibold text-secondary underline-offset-4 hover:underline">
          Voltar para a gestão
        </Link>
      </div>
      {children}
    </>
  );
}

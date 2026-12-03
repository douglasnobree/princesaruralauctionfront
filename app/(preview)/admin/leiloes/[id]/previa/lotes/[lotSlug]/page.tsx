import { notFound } from "next/navigation";
import { AuctionLotDetail } from "@/components/Auction/AuctionLotDetail";
import { getDraftAuctionPreview } from "@/lib/auctions/draft-preview";

export default async function AuctionLotPreviewPage({ params }: {
  params: Promise<{ id: string; lotSlug: string }>;
}) {
  const { id, lotSlug } = await params;
  const auction = await getDraftAuctionPreview(id);
  const index = auction.lots.findIndex((lot) => lot.slug === lotSlug);
  if (index === -1) notFound();

  return <AuctionLotDetail
    auction={auction}
    lot={auction.lots[index]}
    previousLot={auction.lots[index - 1]}
    nextLot={auction.lots[index + 1]}
    previewPath={`/admin/leiloes/${encodeURIComponent(id)}/previa`}
  />;
}

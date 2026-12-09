import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuctionHeader } from "@/components/AuctionHeader/AuctionHeader";
import { AcquisitionCapture } from "@/components/Auction/AcquisitionCapture";
import { SiteAnalytics } from "@/components/Analytics/SiteAnalytics";
import { AuctionAuthHeaderBoundary } from "@/components/Auth/AuctionAuthHeaderBoundary";
import { AuctionMotion } from "@/components/Motion/AuctionMotion";
import { getUser } from "@/lib/auth/server/session";
import { getAuctionAppUrl, getMarketplaceUrl } from "@/lib/config/urls";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/seo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(getAuctionAppUrl()),
  title: {
    default: SITE_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION || undefined },
  applicationName: "PR Leilões",
  category: "agriculture",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/brand/pr-leiloes/favicon.svg", type: "image/svg+xml" },
      {
        url: "/brand/pr-leiloes/favicon.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
    shortcut: "/brand/pr-leiloes/favicon.svg",
    apple: {
      url: "/brand/pr-leiloes/favicon.png",
      sizes: "512x512",
      type: "image/png",
    },
  },
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "PR Leilões",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: "/brand/pr-leiloes/share-preview.png",
        width: 1200,
        height: 630,
        alt: "PR Leilões",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/brand/pr-leiloes/share-preview.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#062518",
  colorScheme: "light",
};

const analyticsId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getUser();
  return (
    <html lang="pt-BR">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        {/* PR Leilões: identidade própria, navegação focada em disputa, lotes e participação; verde floresta, verde folha, amarelo ouro e controles compactos de marketplace. */}
        <AuctionAuthHeaderBoundary><AuctionHeader user={user} /></AuctionAuthHeaderBoundary>
        <AcquisitionCapture />
        <AuctionMotion />
        <main className="min-h-screen">{children}</main>
        <SiteAnalytics
          measurementId={analyticsId && /^G-[A-Z0-9]+$/.test(analyticsId) ? analyticsId : undefined}
          privacyUrl={`${getMarketplaceUrl()}/privacidade`}
          user={user ? { id: user.id, email: user.email, accountType: user.accountType } : null}
        />
      </body>
    </html>
  );
}

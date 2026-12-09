import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
const IMAGE_CACHE_TTL_SECONDS = 60 * 60 * 24 * 30;

const nextConfig: NextConfig = {
	agentRules: false,
	async redirects() {
		return [{ source: "/leiloes", destination: "/", permanent: true }];
	},
	/* config options here */
	// The local Chrome validation uses 127.0.0.1 while Next starts on localhost.
	// Allow the development HMR and Server Action resources from that same local host.
	allowedDevOrigins: isDev ? ["127.0.0.1"] : undefined,
	experimental: {
		// Proxy buffering must also allow the multipart envelope for a 10 MB file.
		proxyClientMaxBodySize: '12mb',
		serverActions: {
			// One image up to 10 MB per request, plus multipart overhead.
			bodySizeLimit: '12mb',
		},
	},
	images: {
		// As imagens dos leilões são dinâmicas e vêm do backend. O navegador
		// acessa essas URLs diretamente, evitando rejeições do /_next/image
		// quando o container é atualizado com uma configuração antiga em cache.
		unoptimized: true,
		formats: ["image/avif", "image/webp"],
		minimumCacheTTL: IMAGE_CACHE_TTL_SECONDS,
		remotePatterns: [
			{
				protocol: "http",
				hostname: "localhost",
				port: "3000",
				pathname: "/BestSellers/**",
			},
			{
				protocol: "http",
				hostname: "localhost",
				port: "3000",
				pathname: "/FeaturedProducts/**",
			},
			{
				protocol: "https",
				hostname: "princesarural.com.br",
				pathname: "/BestSellers/**",
			},
			{
				protocol: "https",
				hostname: "princesarural.com.br",
				pathname: "/FeaturedProducts/**",
			},
			{
				protocol: "http",
				hostname: "localhost",
				port: "4000",
				pathname: "/uploads/**",
			},
			{
				protocol: "http",
				hostname: "127.0.0.1",
				port: "4000",
				pathname: "/uploads/**",
			},
			{
				protocol: "https",
				hostname: "back.princesarural.com.br",
				pathname: "/uploads/**",
			},
		],
	},
};

export default nextConfig;

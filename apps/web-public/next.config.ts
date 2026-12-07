import type { NextConfig } from "next";

const apiTarget = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

const nextConfig: NextConfig = {
  transpilePackages: ["@kopdes/api-client", "@kopdes/shared", "@kopdes/ui"],
  images: {
    unoptimized: true,
  },
  async rewrites() {
    // BR-10: HANYA proxy namespace publik; endpoint privat tidak pernah diekspos di portal ini.
    return [
      {
        source: "/api/v1/public/:path*",
        destination: `${apiTarget}/api/v1/public/:path*`,
      },
    ];
  },
};

export default nextConfig;

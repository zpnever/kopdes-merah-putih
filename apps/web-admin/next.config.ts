import type { NextConfig } from "next";

const apiTarget = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

const nextConfig: NextConfig = {
  transpilePackages: ["@kopdes/api-client", "@kopdes/shared", "@kopdes/ui"],
  async rewrites() {
    return [
      {
        source: "/api/v1/internal/:path*",
        destination: `${apiTarget}/api/v1/internal/:path*`,
      },
      {
        source: "/api/v1/public/assets/:path*",
        destination: `${apiTarget}/api/v1/public/assets/:path*`,
      },
      {
        source: "/api/ready",
        destination: `${apiTarget}/ready`,
      },
    ];
  },
};

export default nextConfig;

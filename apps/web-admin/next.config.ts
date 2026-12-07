import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@kopdes/api-client", "@kopdes/shared", "@kopdes/ui"],
};

export default nextConfig;

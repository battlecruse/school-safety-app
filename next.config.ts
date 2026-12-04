import type { NextConfig } from "next";
import { basePath } from "./src/lib/base-path";

const prefix = basePath();

const nextConfig: NextConfig = {
  output: "export",
  ...(prefix ? { basePath: prefix, assetPrefix: prefix } : {}),
  images: { unoptimized: true },
  trailingSlash: true,
  // Cache Components and partial prefetching are not supported with static export.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

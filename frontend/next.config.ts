import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static export: FastAPI serves the built files from frontend/out.
  output: "export",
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

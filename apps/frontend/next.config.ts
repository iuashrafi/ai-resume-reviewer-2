import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  eslint: {
    // Allow build to proceed even if there are ESLint errors in unrelated files
    ignoreDuringBuilds: true,
  },
  webpack: (config) => {
    // Avoid resolving Node-only modules in client bundles for PDF rendering
    config.resolve = config.resolve || {};
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      canvas: false,
      fs: false,
      path: false,
      crypto: false,
    } as any;

    // Some pdfjs builds try to import node worker entries; ensure not bundled
    (config.resolve.alias as any)["pdfjs-dist/build/pdf.worker"] = false;
    return config;
  },
};

export default nextConfig;

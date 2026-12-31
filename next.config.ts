import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module: it has to be required at runtime, not bundled.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;

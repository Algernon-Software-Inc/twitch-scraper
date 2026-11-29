import type { NextConfig } from "next";

const config: NextConfig = {
  // Loads its WASM files from disk, so it cannot be bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default config;

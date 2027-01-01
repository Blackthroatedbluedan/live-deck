import { defineConfig } from "vite";
import path from "path";

export default defineConfig({
  root: ".",
  publicDir: false,
  server: { port: 5173, open: false },
  assetsInclude: ["**/*.hdr"],
  resolve: {
  },
  build: {
    outDir: "artifacts/dev",
    emptyOutDir: true,
  },
});
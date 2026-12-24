import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // works from any address or subfolder
  publicDir: "../data/out", // the pipeline's output is the site's data
  build: {
    outDir: "../dist", emptyOutDir: true, chunkSizeWarningLimit: 1500,
    rollupOptions: { input: ["index.html", "region.html"].map((page) => fileURLToPath(new URL(page, import.meta.url))) },
  },
});

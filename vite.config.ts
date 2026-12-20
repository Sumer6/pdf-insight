import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "/pdf-insight/",
  plugins: [react()],
  // Tesseract requests a fixed filename relative to langPath.
  build: {
    rollupOptions: {
      output: {
        assetFileNames: (asset) =>
          asset.names.includes("pol.traineddata.gz")
            ? "ocr/pol.traineddata.gz"
            : "assets/[name]-[hash][extname]",
      },
    },
  },
  server: { proxy: { "/api": "http://127.0.0.1:3000" } },
});

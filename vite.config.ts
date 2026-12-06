import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      // The Partner Up Foundation page is its own static page at /partner-up/.
      input: {
        main: path.resolve(__dirname, "index.html"),
        partnerUp: path.resolve(__dirname, "partner-up/index.html"),
      },
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("react-dom") || id.includes("react/") || id.includes("scheduler")) return "react";
          if (id.includes("@tanstack/react-query")) return "query";
          if (id.includes("leaflet") || id.includes("react-leaflet")) return "maps";
          if (id.includes("@radix-ui")) return "radix";
          if (id.includes("lucide-react")) return "icons";
          return undefined;
        },
      },
    },
  },
});

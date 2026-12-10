import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        assetFileNames(assetInfo) {
          if (assetInfo.names.some((name) => name.endsWith(".css"))) {
            return "solstice.min.css";
          }

          return "assets/[name]-[hash][extname]";
        },
      },
    },
  },
  server: {
    open: true,
  },
});

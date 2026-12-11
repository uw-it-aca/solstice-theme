import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
);

export default defineConfig({
  base: "./",
  plugins: [
    {
      name: "solstice-version",
      transformIndexHtml(html) {
        return html.replaceAll("__SOLSTICE_VERSION__", version);
      },
    },
  ],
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

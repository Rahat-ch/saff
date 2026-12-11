import { resolve } from "node:path";
import { defineConfig } from "vite";

// Static build: relative asset paths so it works under a GitHub Pages subpath (/saff/).
// Two pages: the landing page at / and the web app at /app/. public/ (icon, privacy.html, screens) is copied as is.
export default defineConfig({
  base: "./",
  build: {
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        app: resolve(import.meta.dirname, "app/index.html"),
      },
    },
  },
});

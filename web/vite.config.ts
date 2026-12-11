import { defineConfig } from "vite";

// Static build: relative asset paths so it works under a GitHub Pages subpath (/saff/).
export default defineConfig({
  base: "./",
});

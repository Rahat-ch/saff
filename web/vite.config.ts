import { resolve } from "node:path";
import { defineConfig } from "vite";

// Static build served at the root of trysaff.com.
// Three pages: the landing page at /, the web app at /app/ and /privacy.html. public/ (icons, screens, og.png) is copied as is.
export default defineConfig({
  base: "/",
  build: {
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        app: resolve(import.meta.dirname, "app/index.html"),
        privacy: resolve(import.meta.dirname, "privacy.html"),
      },
    },
  },
});

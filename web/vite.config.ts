import { defineConfig } from "vite";

// In development, /api goes to the local Saff server.
export default defineConfig({
  server: { proxy: { "/api": "http://localhost:8787" } },
});

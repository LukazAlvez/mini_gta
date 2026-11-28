import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: true, // acessível pela LAN
    port: 5173,
    proxy: {
      "/ws": { target: "ws://localhost:3000", ws: true },
      "/api": { target: "http://localhost:3000" },
      "/music": { target: "http://localhost:3000" },
      "/textures": { target: "http://localhost:3000" },
    },
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 2000,
  },
});

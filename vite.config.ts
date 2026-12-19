import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import { fileURLToPath } from "node:url";
export default defineConfig({
  // DEV_HTTPS=1 serves the dev site over https with a self-made certificate, so phones on
  // the same Wi-Fi can use the camera location (browsers allow GPS only on secure pages).
  plugins: [react(), tailwind(), ...(process.env.DEV_HTTPS === "1" ? [basicSsl()] : [])],
  optimizeDeps: { include: ["leaflet", "react-leaflet"] },
  // Dev: /api goes to the FastAPI backend, so the session cookie stays same-origin.
  // Production: configure the same rewrite on the static host (e.g. vercel.json).
  server: {
    proxy: {
      "/api": {
        target: process.env.VITE_PROXY_TARGET ?? "http://127.0.0.1:8000",
        changeOrigin: false,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Large shared libraries get their own files: smaller first download, better caching.
        manualChunks: {
          react: ["react", "react-dom", "react-router"],
          validation: ["zod"],
          motion: ["motion"],
          data: ["@tanstack/react-query"],
          dialog: ["@radix-ui/react-dialog"],
          icons: ["lucide-react"],
        },
      },
    },
  },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["tests/**/*.test.ts"] },
});

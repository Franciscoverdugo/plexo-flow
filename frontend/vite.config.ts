import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Dev: open http://localhost:5175 . Vite proxies /api and /admin-django to Django on :8095.
export default defineConfig({
  // Ruta base: "/" en la Mac; en el servidor se compila con PLEXO_BASE=/flow/ (plexoconsulting.com/flow/).
  base: process.env.PLEXO_BASE || "/",
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Librerías aparte: cambian poco, el navegador las guarda en caché entre versiones de la app.
        manualChunks: { react: ["react", "react-dom", "react-router-dom", "@tanstack/react-query"], lienzo: ["@xyflow/react"] },
      },
    },
  },
  server: {
    port: 5175,
    host: true,
    proxy: {
      "/api": "http://127.0.0.1:8095",
      "/admin-django": "http://127.0.0.1:8095",
      "/static": "http://127.0.0.1:8095",
    },
  },
});

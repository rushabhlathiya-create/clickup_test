import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In dev, forward /api to the Node backend (npm run server).
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": { target: process.env.API_URL || "http://localhost:3001", xfwd: true } } },
});

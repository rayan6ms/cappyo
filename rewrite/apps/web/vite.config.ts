import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), solid()],
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["@ui-sdk/core"],
  },
});

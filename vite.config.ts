import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { rmSync } from "fs";
import type { Plugin } from "vite";

// "npm run build:demo": a static site with invented data that never talks to Supabase
// or the AI server, under the project's own name.
const isDemo = process.env.VITE_DEMO === "1";
const DEMO_ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%231F637A'/%3E%3Cpath d='M7 24V11l6 4v-4l6 4v-4l6 4v9z' fill='white'/%3E%3C/svg%3E";

const demoPage = (): Plugin => ({
  name: "demo-page",
  transformIndexHtml: (html) =>
    html
      .replace('type="image/png" href="/kerry.png"', `type="image/svg+xml" href="${DEMO_ICON}"`)
      .replace(/Kerry — Predictive Maintenance( for Food Manufacturing)?/g, "Alchemy demo | Predictive Maintenance")
      .replace('content="Kerry"', 'content="Alchemy"'),
  writeBundle: ({ dir }) => rmSync(path.join(dir!, "kerry.png"), { force: true }),
});

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [react(), mode === "development" && componentTagger(), isDemo && demoPage()].filter(Boolean),
  resolve: {
    alias: {
      ...(isDemo && {
        "@/integrations/supabase/client": path.resolve(__dirname, "./src/demo/client.ts"),
      }),
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
}));

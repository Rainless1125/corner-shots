import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // 不監看 Rust 端:編譯時 target\ 內的檔案會被鎖住,監看它會讓 Vite 因 EBUSY 崩潰
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_"],
  build: { target: "chrome105", minify: "esbuild", sourcemap: false },
});

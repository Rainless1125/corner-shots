import { defineConfig } from "@playwright/test";

/**
 * 介面測試:以模擬的 Tauri 後端,在一般瀏覽器中測試前端行為。
 * 先 `npm run build`,再由 `vite preview` 提供建置後的頁面。
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    // 與彈出視窗相同的大小
    viewport: { width: 420, height: 560 },
    colorScheme: "dark",
    trace: "off",
    // 本機若已有預先安裝的 Chromium(例如雲端開發環境),可用環境變數指定
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});

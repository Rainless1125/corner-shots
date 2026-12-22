# corner-shots

[![Release](https://img.shields.io/github/v/release/Rainless1125/corner-shots?style=flat-square&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC)](https://github.com/Rainless1125/corner-shots/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D6?style=flat-square)](https://github.com/Rainless1125/corner-shots/releases/latest)
[![Portable](https://img.shields.io/badge/%E5%85%8D%E5%AE%89%E8%A3%9D-%E5%96%AE%E6%AA%94%20EXE-22C55E?style=flat-square)](#免安裝與隱私保證)
[![Offline](https://img.shields.io/badge/100%25%20%E9%9B%A2%E7%B7%9A-%E9%9B%B6%E8%83%8C%E6%99%AF%E9%80%A3%E7%B6%B2-6366F1?style=flat-square)](#免安裝與隱私保證)

> **游標移到螢幕角落，0.25 秒叫出你的 Windows 效率工作台。**  
> 截圖拖放、簡報標註美化、剪貼文字與圖片、常用模板、跨資料夾收檔、簡報色票配色與離線取字——全都收進一個**免安裝、零背景連網、刪掉就乾淨**的單一 `.exe`。

## 實機預覽

<p align="center">
  <img src="docs/screenshots/editor-beautify.png" alt="圖片標註 2.0 與簡報美化視窗：聚光燈聚焦、品牌色標註、馬賽克打碼與商務藍底外框" width="100%" />
  <br />
  <sub><b>圖片標註 2.0 ＋ 簡報美化視窗</b>：聚光燈聚焦重點、不可逆馬賽克打碼、連動常用色票庫與一鍵套用簡報外框</sub>
</p>

| 右下角 0.25 秒彈出工作台 | 螢幕取色 ＋ 簡報色票庫與投影對比度 |
| :---: | :---: |
| <img src="docs/screenshots/popup-shots.png" alt="主視窗截圖分頁：依今天與昨天整理縮圖，點擊複製、按住直接拖放" width="380" /> | <img src="docs/screenshots/color-studio.png" alt="螢幕取色簡報色票工作室：自動生成 4 階同色系、WCAG 2.1 投影對比度檢查與常用色票庫" width="380" /> |

---

## 立即下載

前往 [**Releases 最新版本**](https://github.com/Rainless1125/corner-shots/releases/latest) 下載（兩種格式內容相同）：

- **`corner-shots.exe`** — 下載後雙擊直接執行，不用安裝。
- **`corner-shots-vX.Y.Z-windows.zip`** — 若公司網路阻擋 `.exe`，下載 zip 解壓即可使用。

**三步上手：**
1. 雙擊執行 `corner-shots.exe`（常駐在右下角系統匣，支援深淺主題與原生毛玻璃）。
2. 把滑鼠移到**螢幕右下角停留約 0.25 秒**（或改用自訂全域快捷鍵）叫出面板。
3. **點一下**直接複製、**按住拖曳**直接丟進 PowerPoint / Line / Teams / 瀏覽器。

---

## 為什麼值得一試？

- **單檔免安裝，不弄髒系統**：不需 VC++ 執行階段，不寫入 `%APPDATA%`；所有資料都在同層 `data/` 資料夾，不想用時直接刪除即可。
- **隱私優先，100% 離線運作**：截圖標註、馬賽克打碼、色票分析與 OCR 取字全在本機執行，自動略過密碼管理器（Bitwarden、1Password、KeePass 等）內容，不會偷偷連網。
- **專為日常辦公與做簡報設計**：標註好的圖一鍵複製**透明圓角＋柔和投影 PNG** 直接貼進投影片；螢幕取色直接幫你算好同色系階調與投影機對比度建議。

---

## 核心功能

### 1. 截圖秒取 ＋ 簡報標註美化 2.0 ＋ 螢幕釘選浮窗
- **截圖分頁**：自動整理最新截圖縮圖；**點擊**複製原圖、**拖曳**直接投放給其他程式、**`Shift+點擊`** 複製檔案路徑、懸浮放大預覽，頂部並可一鍵啟動 **Windows 內建截圖（`Win+Shift+S`）**。
- **釘選到螢幕最上層（螢幕對照浮窗）**：對截圖右鍵、剪貼圖片懸浮鈕／右鍵，或於標註視窗底部按「**釘選到螢幕**」，即可把參考圖無邊框置頂浮在所有視窗上方（最多同時 12 張）——**任意拖曳、滾輪縮放、`Ctrl+滾輪` 調透明度、雙擊或 `Esc` 關閉、`Ctrl+C` 複製**，對照數據、簡報或表單完全不必來回 `Alt+Tab`；系統匣亦可一鍵「關閉全部螢幕釘選」。
- **極簡標註與簡報外框**：對截圖或剪貼圖片點「標註與美化…」開啟獨立視窗：
  - 內建 **框選 / 箭頭 / 不可逆馬賽克 / 步驟編號 ①②③ / 螢光 / 文字標籤（底色／純字切換）/ 聚光燈聚焦 (`7`) / 32 種辦公圖示 (`8`，支援選色與純圖示／圓底徽章)**，畫布按 **滑鼠右鍵 / `Esc` / `V`** 隨時快速切回選取移動、縮放、改色、雙擊改字或單筆刪除（完整 `Ctrl+Z` / `Ctrl+Y`）。
  - **非破壞性裁切 (`C`)**：支援自由裁切或鎖定 **`16:9` / `4:3` / `1:1`** 簡報比例，隨時重設或 `Ctrl+Z` 復原。
  - **連動常用色票庫**：頂部色盤旁直接選用你在主視窗收藏的公司／客戶品牌色，視覺風格與投影片零誤差。
  - 右側一鍵套用 **透明浮卡 / 簡報白卡 / 商務藍底 / 深色展示**，或微調留白、圓角、陰影與細邊框。
  - 按 **`Ctrl+C` 複製圖片** 同時寫入透明 PNG 與 CF_DIB，貼進 PowerPoint / Google Slides 無縫不帶白底；亦可一鍵釘選到螢幕、存回截圖資料夾或另存 PNG/JPEG。

### 2. 日常必備 5 大分頁，隨叫隨到

| 分頁 | 幫你省下什麼事 |
|---|---|
| **剪貼** | 自動暫存最近複製的**文字與圖片**（如 `Win+Shift+S`、網頁圖片），點一下再複製，圖片可直接釘選到螢幕最上層、進入標註美化、快速存回截圖資料夾或另存新檔。 |
| **釘選** | 永久保存常用回覆、簽名檔與範本，支援 `{{date}}`、`{{MyName}}` 等動態與個人自訂變數，點選複製時自動填入。 |
| **檔案** | 在不同資料夾陸續對檔案／資料夾按 `Ctrl+C` 集中收集，一次勾選複製貼上或直接拖曳過去（一律複製不搬移原檔）。 |
| **捷徑** | 把常用資料夾、檔案或網址直接拖進來整理排序，之後點一下立刻開啟。 |
| **便條** | 隨手記電話、單號與待辦，第一行自動當標題、邊打邊存、頂部一鍵複製全文。 |

### 3. 內建 4 合 1 效率小工具
- **隨手計算機**：直接打算式（如 `1200*1.05`、`200+5%`），支援全形符號與千分位，按 `Enter` 複製純數字直接貼 Excel。
- **螢幕取色 ＋ 簡報色票庫**：
  - 放大鏡精準取色（方向鍵微調 1px），也可手動輸入 `#HEX`。
  - 自動生成 **簡報同色系 4 階配色**（`極淺底 10%` / `邊框 25%` / `主色 100%` / 保證高對比可讀的 `深色標題`），附迷你簡報資訊卡預覽，點一下複製 HEX 或整組帶走。
  - **WCAG 2.1 投影對比度檢查**：直接告訴你這個底色配白字還是黑字在投影機上才清楚，並提醒放白底當字色是否偏淡。
  - **持久化常用色票庫**：將公司主色、客戶品牌色依群組分類永久保存，隨時一鍵複製 HEX 或 RGB。
- **離線螢幕取字**：框選畫面任意區域，呼叫 Windows 10/11 內建離線 OCR 擷取文字並自動複製。
- **療癒像素貓咪**：在工具角落養一隻像素風小貓陪你上班！支援取名、6 種花色與升級解鎖小配件，打開視窗會迎接你、眼睛跟著游標看；可直接在牠身上來回撫摸（頭、下巴、背、肚子反應各不同），揮逗貓棒會壓低身體扭屁股再飛撲，餓了會坐在碗邊討罐頭；**開著程式每累積 30 分鐘自動領 1 罐頭與 +25 經驗值**。

---

## 免安裝與隱私保證

<details>
<summary><b>📌 快捷鍵、個人化設定、動態變數與單檔備份還原</b></summary>

- **觸發與關閉方式**：可自訂四個角落、停留時間、熱區大小、開關熱角、全螢幕程式自動暫停（僅針對游標所在螢幕），以及「滑鼠移開即關閉」或「點選 × 關閉」模式。
- **全域快捷鍵**（預設關閉）：可在設定分別開啟並自訂「叫出視窗」、「直接螢幕取字」、「直接螢幕取色」組合鍵。
- **釘選動態與自訂變數**：
  - 時間變數：`{{date}}`（YYYY-MM-DD）、`{{time}}`（HH:MM）、`{{datetime}}`、`{{date8}}`（YYYYMMDD）、`{{weekday}}`（週一～週日）
  - 個人自訂變數（於設定填入）：`{{MyName}}`、`{{MyPhone}}`、`{{MyEmail}}`、`{{MyAddress}}`、`{{CustomText_01}}`、`{{CustomText_02}}`、`{{CustomText_03}}`
- **一鍵備份與還原**：於「設定 → 備份與更新」將所有設定、釘選與自訂變數、捷徑、便條、簡報色票庫與療癒貓咪存檔匯出成單一 JSON 檔，換機一秒還原。
- **已知限制**：以系統管理員身分執行的視窗上方可能無法正常觸發熱角。

</details>

<details>
<summary><b>📦 本機資料結構、手動更新、完全移除與系統需求</b></summary>

- **系統需求**：Windows 10 / 11；需要 Microsoft Edge WebView2 執行階段（Windows 11 內建，Windows 10 若缺少會在啟動時提示引導安裝）。
- **資料位置**：所有檔案皆保存在 `corner-shots.exe` 同層的 `data/` 資料夾，不寫入 `%APPDATA%` / `%LOCALAPPDATA%`：

| 路徑 | 內容 |
|---|---|
| `data/settings.json` | 偏好設定與釘選自訂變數 |
| `data/pins.json` | 釘選的常用文字（最多 100 筆） |
| `data/palettes.json` | 收藏的簡報常用色票庫（最多 20 組） |
| `data/shortcuts.json` | 捷徑分頁的資料夾、檔案與網址 |
| `data/notes.json` | 便條分頁的內容（最多 200 張） |
| `data/cat.json` | 療癒像素貓咪的名字、花色、配件、等級、罐頭與陪伴紀錄 |
| `data/thumbs/` | 截圖縮圖快取 |
| `data/webview/` | WebView2 使用者資料 |
| `data/debug.log` | 診斷紀錄（不含個人資料，超過 256KB 自動輪替） |

> 註：剪貼簿歷史、檔案暫存、計算機歷史、最近取色與取字紀錄僅存於記憶體，結束程式即清空。唯有你**主動開啟**「開機自動啟動」時，才會寫入 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`（關閉即移除）。

- **手動更新**：程式不自動連網。在系統匣選「**檢查更新…**」或於設定頁點「**檢查更新**」，下載新版 zip 解壓後，先從系統匣「結束」舊版，直接以新版 `corner-shots.exe` 覆蓋即可保留所有資料。
- **完全移除**：先在系統匣取消勾選「開機自動啟動」並結束程式，再刪除 `corner-shots.exe` 與 `data/` 資料夾即可。

</details>

<details>
<summary><b>🛠️ 開發、測試與打包（給開發者）</b></summary>

**環境需求**：Rust 工具鏈、Visual Studio 2022 C++ Build Tools（含 Windows SDK）、Node.js 22。

```bash
# 本機開發
npm install
npm run tauri dev

# 測試（Playwright 介面測試以 tests/e2e/fixtures.ts 模擬後端，跨平台可跑）
npm run test:unit                  # 前端純邏輯單元測試
npm run build && npm run test:e2e  # 介面 E2E 測試（首次需 npx playwright install chromium）
cd src-tauri && cargo test         # Rust 單元測試

# 打包單一免安裝 exe（輸出於 src-tauri/target/release/corner-shots.exe）
npm run tauri build -- --no-bundle
```

GitHub Actions（`.github/workflows/build.yml`）會在 PR、`main` 與 `v*` 標籤時執行前端測試、Rust 建置與無 VC++ 相依檢查；推送 `v*` 標籤時自動建立 Release 並附上 `.exe` 與 `.zip`。

</details>

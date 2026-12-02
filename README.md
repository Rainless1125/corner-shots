# corner-shots

游標停在螢幕角落(預設右下角)時,彈出毛玻璃視窗,顯示截圖資料夾的縮圖。
點擊縮圖複製圖片,也可以像檔案總管一樣把縮圖拖曳到其他程式。

## 下載
到 [Releases](https://github.com/Rainless1125/corner-shots/releases) 下載最新版本,兩種格式內容相同:
- `corner-shots.exe`:直接執行。
- `corner-shots-vX.Y.Z-windows.zip`:無法直接下載 exe 的環境可改下載 zip,解壓縮後執行。

## 使用
- 把游標移到螢幕右下角並停留約 0.25 秒,視窗就會彈出。
- **點擊**縮圖:複製原圖到剪貼簿。**Shift+點擊**:複製檔案路徑。**拖曳**:投放到其他程式。
- 縮圖按**右鍵**:複製圖片/路徑、開啟檔案位置、用預設程式開啟、刪除到資源回收筒(需再按一次確認,可從資源回收筒還原)。
- **剪貼簿分頁**:上方分頁切換「截圖 / 剪貼簿 / 釘選 / 檔案 / 捷徑 / 便條」。剪貼簿分頁列出最近複製的文字,點一下就會放回剪貼簿(跟點截圖一樣,之後按 Ctrl+V 貼上)。
  歷史只保存在記憶體,結束程式即清空;密碼管理器(Bitwarden、1Password、KeePass 等)標記為不記錄的內容會自動略過。可在設定中關閉或調整保留筆數。
  常用的文字可按 ☆ **釘選**:釘選的項目會移到第三個「釘選」分頁(可按住拖曳調整順序),保存到 `data/pins.json`,重開程式、清除歷史或關閉記錄都不受影響(最多 100 筆)。
- **檔案分頁**:在檔案總管對檔案或資料夾按 Ctrl+C,會記錄到「檔案」分頁,可以從不同資料夾陸續累積。勾選後按「複製」,到目標資料夾按 Ctrl+V 即可一次貼上;也可以把勾選的檔案直接拖曳到目標資料夾。一律以「複製」貼上(不會搬移原檔),清單只保存在記憶體。右鍵可複製單一或已選的項目、開啟檔案位置、用預設程式開啟(資料夾則直接打開),或從清單移除(不會刪除檔案)。
- **捷徑分頁**:手動新增常用的資料夾、檔案路徑或網址(可貼上檔案總管「複製路徑」的結果,也可以把資料夾拖進分頁),之後點一下即開啟。按住拖曳可調整順序;右鍵可編輯、上移/下移、複製路徑、刪除。捷徑保存在 `data/shortcuts.json`。
- **便條分頁**:可建立多張便條,隨手記下電話、單號、待辦等。第一行會當作標題,打字時自動儲存(不用按存檔);新增後什麼都沒寫就離開的空白便條會自動刪除。列表可按住拖曳調整順序、用上方搜尋框找內文;右鍵可開啟、複製全文或刪除(刪除需按兩次確認)。便條保存在 `data/notes.json`(最多 200 張)。
- **快捷鍵**(預設關閉):在設定中開啟並自訂組合鍵(需包含 Ctrl、Alt 或 Win),按一次叫出、再按一次關閉。
- **關閉方式**:可在設定中選擇「滑鼠移開即關閉」(預設)或「點選 × 關閉」。後者複製後不會自動收起,方便連續複製。
- 系統匣圖示:左鍵切換顯示;右鍵開啟選單(設定、開機自動啟動、結束)。
- 設定可調整截圖資料夾(預設 `%USERPROFILE%\Pictures\Screenshots`)、觸發角落、停留時間、熱區大小、關閉方式與快捷鍵。

## 更新
程式不會自動連網。要更新時,在系統匣選單選「**檢查更新…**」,或到設定的「關於與更新」按「檢查更新」:
有新版本時按「下載 zip」,用瀏覽器下載後解壓縮,先在系統匣「結束」舊版,再用新的 `corner-shots.exe` 取代舊檔(放在同一個資料夾,設定與資料會保留)。
檢查更新只會從 GitHub 讀取最新版本資訊,不會傳送任何資料。

## 免安裝與移除
單一 `corner-shots.exe`,不需安裝、不需 VC++ Redistributable。所有資料都放在 exe 旁邊的 `data/` 資料夾:

| 路徑 | 內容 |
|---|---|
| `data/settings.json` | 設定 |
| `data/thumbs/` | 縮圖快取(只保留最近 N 張) |
| `data/webview/` | WebView2 使用者資料 |
| `data/shortcuts.json` | 捷徑分頁的資料夾、檔案與網址 |
| `data/notes.json` | 便條分頁的內容 |
| `data/pins.json` | 剪貼簿中釘選的文字(只有你主動釘選的才會存) |
| `data/debug.log` | 診斷紀錄(每次彈出時的視窗狀態,不含個人資料;超過 256KB 自動輪替) |

不會寫入 `%APPDATA%` / `%LOCALAPPDATA%`。唯一的例外是你**主動開啟**「開機自動啟動」時,會寫入目前使用者的 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`;關閉該選項會移除。

**移除**:先在系統匣選單取消「開機自動啟動」,結束程式,再刪除 exe 與 `data/` 資料夾即可。

## 系統需求
- Windows 10 / 11。
- Microsoft Edge WebView2 執行階段:Windows 11 內建;Windows 10 若缺少,程式啟動時會提示並引導安裝。

## 已知限制
- 前景是全螢幕程式(遊戲、簡報、全螢幕影片)時不會彈出。
- 以系統管理員身分執行的視窗上方,可能無法正常觸發。

## 開發
需要:Rust 工具鏈、Visual Studio 2022 C++ Build Tools(含 Windows SDK)、Node.js 22。

```
npm install
npm run tauri dev
```

## 測試
```
npm run test:unit                  # 前端純邏輯(Node.js 內建測試工具)
npm run build && npm run test:e2e  # 介面測試(Playwright,模擬 Tauri 後端)
cd src-tauri && cargo test         # Rust 單元測試
```
介面測試在一般瀏覽器中執行前端,後端以 `tests/e2e/fixtures.ts` 模擬,不需要 Windows。
第一次執行前需安裝瀏覽器:`npx playwright install chromium`。

## 打包
```
npm run tauri build -- --no-bundle
```
輸出為 `src-tauri/target/release/corner-shots.exe`(前端已內嵌)。
GitHub Actions(`.github/workflows/build.yml`)會在 PR、`main` 與 `v*` 標籤時於 Windows 上建置、跑測試、檢查 exe 未依賴 VC++ 執行階段,並上傳成品;推送 `v*` 標籤時自動建立 Release,附上 exe 與 zip。

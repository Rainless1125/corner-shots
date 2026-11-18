# corner-shots

游標停在螢幕右下角時彈出毛玻璃視窗,顯示截圖縮圖,點選複製或拖曳到其他應用程式。

## 開發環境(Windows 10/11)
Rust 工具鏈、Visual Studio 2022 C++ Build Tools(含 Windows SDK)、Node.js

```
npm install
npm run tauri dev
```

資料(WebView2、快取、設定)一律放在 exe 旁的 `data/`,不寫入 AppData。

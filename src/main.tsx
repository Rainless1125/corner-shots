import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Editor from "./Editor";
import Pin from "./Pin";
import Settings from "./Settings";
import "./styles.css";

// 同一份前端供四個視窗使用:彈出視窗(預設)、設定視窗(?view=settings)、圖片標註視窗(?view=editor)與螢幕釘選浮窗(?view=pin)
const view = new URLSearchParams(window.location.search).get("view");

// 關閉 WebView 內建的右鍵選單(重新整理、另存新檔…),只在輸入框保留,方便貼上文字
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement)) e.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {view === "settings" ? <Settings /> : view === "editor" ? <Editor /> : view === "pin" ? <Pin /> : <App />}
  </React.StrictMode>,
);

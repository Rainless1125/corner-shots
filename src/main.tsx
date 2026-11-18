import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import Settings from "./Settings";
import "./styles.css";

// 同一份前端供兩個視窗使用:彈出視窗(預設)與設定視窗(?view=settings)
const view = new URLSearchParams(window.location.search).get("view");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>{view === "settings" ? <Settings /> : <App />}</React.StrictMode>,
);

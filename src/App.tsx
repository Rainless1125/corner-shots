import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";

export default function App() {
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const subs = [
      listen("popup-shown", () => setShown(true)),
      listen("popup-hiding", () => setShown(false)),
    ];
    return () => { subs.forEach((s) => s.then((f) => f())); };
  }, []);

  return (
    <main className={`panel ${shown ? "is-shown" : ""}`}>
      <h1>corner-shots</h1>
      <p>彈出視窗測試(階段 3)</p>
    </main>
  );
}

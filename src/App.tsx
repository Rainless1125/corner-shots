import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";

interface Rect { left: number; top: number; right: number; bottom: number }
interface TriggerPayload { monitor: Rect; workArea: Rect; scale: number; cursor: [number, number] }

export default function App() {
  const [last, setLast] = useState<TriggerPayload | null>(null);

  useEffect(() => {
    const un = listen<TriggerPayload>("hot-corner-triggered", (e) => setLast(e.payload));
    return () => { un.then((f) => f()); };
  }, []);

  return (
    <main className="panel">
      <h1>corner-shots</h1>
      <p>熱區觸發測試(階段 2)</p>
      <pre>{last ? JSON.stringify(last, null, 2) : "尚未觸發"}</pre>
    </main>
  );
}

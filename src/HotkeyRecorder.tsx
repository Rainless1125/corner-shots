import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

/** 修飾鍵本身的 code,單獨按下時只更新預覽,不算完成 */
const MODIFIER_CODES = new Set([
  "ControlLeft", "ControlRight", "AltLeft", "AltRight", "ShiftLeft", "ShiftRight", "MetaLeft", "MetaRight",
]);

/** 把儲存格式(Ctrl+Alt+KeyA)轉成好讀的樣子(Ctrl + Alt + A) */
export function prettyKeys(keys: string): string {
  return keys
    .split("+")
    .map((k) =>
      k === "Super" ? "Win"
        : k.startsWith("Key") ? k.slice(3)
        : k.startsWith("Digit") ? k.slice(5)
        : k.startsWith("Arrow") ? k.slice(5)
        : k.startsWith("Numpad") ? `Num ${k.slice(6)}`
        : k,
    )
    .join(" + ");
}

const modsOf = (e: KeyboardEvent) =>
  [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Super"].filter(Boolean) as string[];

interface Props {
  value: string;
  disabled: boolean;
  onChange: (keys: string) => void;
  onHint: (msg: string | null) => void;
}

/**
 * 點擊後進入錄製狀態,按下想要的組合鍵即完成;Esc 取消。
 * 錄製期間暫停目前的全域快捷鍵,否則按下它會直接觸發彈出視窗而錄不到。
 */
export function HotkeyRecorder({ value, disabled, onChange, onHint }: Props) {
  const [recording, setRecording] = useState(false);
  const [preview, setPreview] = useState("");
  const recordingRef = useRef(false);

  const stop = () => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    setRecording(false);
    setPreview("");
    invoke("resume_hotkey");
  };

  const start = () => {
    if (disabled || recordingRef.current) return;
    recordingRef.current = true;
    setRecording(true);
    onHint(null);
    invoke("suspend_hotkey");
  };

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const mods = modsOf(e);
      if (e.code === "Escape" && mods.length === 0) return stop();
      if (MODIFIER_CODES.has(e.code)) return setPreview(mods.join(" + ") + " + …");
      if (!mods.some((m) => m !== "Shift")) {
        onHint("快捷鍵至少要包含 Ctrl、Alt 或 Win 其中一個");
        return;
      }
      onHint(null);
      onChange([...mods, e.code].join("+"));
      stop();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", stop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", stop);
    };
  }, [recording]); // eslint-disable-line react-hooks/exhaustive-deps

  // 元件卸載(例如關閉設定視窗)時若還在錄製,恢復快捷鍵
  useEffect(() => () => stop(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <button
      type="button"
      className={`hotkey-rec ${recording ? "is-recording" : ""}`}
      disabled={disabled}
      onClick={recording ? stop : start}
      title={recording ? "按下想要的組合鍵,Esc 取消" : "點擊後按下新的快捷鍵"}
    >
      {recording ? preview || "請按下快捷鍵…" : prettyKeys(value)}
    </button>
  );
}

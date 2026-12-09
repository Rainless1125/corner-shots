import { useEffect, useState } from "react";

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
  recording: boolean;
  onStart: () => void;
  onStop: () => void;
  onChange: (keys: string) => void;
  onHint: (msg: string | null) => void;
  ariaLabel?: string;
}

/**
 * 點擊後進入錄製狀態,按下想要的組合鍵即完成;Esc 取消。
 * 錄製期間由上層統一暫停所有全域快捷鍵,避免按下既有快捷鍵直接觸發對應動作。
 */
export function HotkeyRecorder({ value, disabled, recording, onStart, onStop, onChange, onHint, ariaLabel }: Props) {
  const [preview, setPreview] = useState("");

  useEffect(() => {
    if (!recording) {
      setPreview("");
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const mods = modsOf(e);
      if (e.code === "Escape" && mods.length === 0) return onStop();
      if (MODIFIER_CODES.has(e.code)) return setPreview(mods.join(" + ") + " + …");
      if (!mods.some((m) => m !== "Shift")) {
        onHint("快捷鍵至少要包含 Ctrl、Alt 或 Win 其中一個");
        return;
      }
      onHint(null);
      onChange([...mods, e.code].join("+"));
      onStop();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", onStop);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", onStop);
    };
  }, [recording]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <button
      type="button"
      className={`hotkey-rec ${recording ? "is-recording" : ""}`}
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={() => { if (!disabled) (recording ? onStop : onStart)(); }}
      title={recording ? "按下想要的組合鍵,Esc 取消" : "點擊後按下新的快捷鍵"}
    >
      {recording ? preview || "請按下快捷鍵…" : prettyKeys(value)}
    </button>
  );
}

import { useEffect, useRef } from "react";

export type ShortcutHandlers = Record<string, () => void>;

const NON_TEXT_INPUT_TYPES = new Set(["radio", "checkbox", "button", "submit", "reset"]);

const SUPPORTED_KEYS = new Set([
  "a",
  "b",
  "c",
  "d",
  "e",
  "f",
  "t",
  "y",
  "n",
  "s",
  "g",
  "?",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "arrowleft",
  "arrowright",
  "enter",
  " ",
  "escape",
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = ((target as HTMLInputElement).type || "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * 监听全局单键快捷键。
 * 自动忽略可编辑控件内或按下 Ctrl/Meta/Alt 时的按键，并使用 ref 保存最新 handlers。
 */
export function useKeyboardShortcuts(handlers: ShortcutHandlers, enabled = true): void {
  const handlersRef = useRef<ShortcutHandlers>(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      const key = event.key.toLowerCase();
      if (!SUPPORTED_KEYS.has(key)) return;

      const handler = handlersRef.current[key];
      if (!handler) return;

      event.preventDefault();
      handler();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}

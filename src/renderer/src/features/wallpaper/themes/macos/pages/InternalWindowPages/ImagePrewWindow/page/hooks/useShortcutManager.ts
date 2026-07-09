import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_SHORTCUTS, SHORTCUTS_STORAGE_KEY } from '../consts/shortcuts';
import { ShortcutConfig, ShortcutMap, ShortcutTool } from '../consts/types';
import { Storage } from '../../../../../../../../../utils/storage';

const isValidKey = (key: string) => {
  if (!key) return false;
  if (/^[a-z0-9]$/i.test(key)) return true;
  if (/^f([1-9]|1[0-2])$/i.test(key)) return true;
  return false;
};

const isBrowserReservedShortcut = (sc: ShortcutConfig) => {
  const key = String(sc.key || '').toLowerCase();
  if (sc.ctrl && ['w', 't', 'r', 'n', 'p'].includes(key)) return true;
  if (sc.alt && key === 'f4') return true;
  return false;
};

const normalizeShortcut = (sc: ShortcutConfig | null) => {
  if (!sc || !isValidKey(sc.key)) return null;
  return {
    ctrl: !!sc.ctrl,
    alt: !!sc.alt,
    shift: !!sc.shift,
    key: String(sc.key).toLowerCase(),
  };
};

const formatShortcut = (sc?: ShortcutConfig | null) => {
  if (!sc || !sc.key) return '未设置';
  const parts: string[] = [];
  if (sc.ctrl) parts.push('Ctrl');
  if (sc.alt) parts.push('Alt');
  if (sc.shift) parts.push('Shift');
  parts.push(String(sc.key).toUpperCase());
  return parts.join('+');
};

export const useShortcutManager = () => {
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(DEFAULT_SHORTCUTS);
  const [capturingTool, setCapturingTool] = useState<ShortcutTool | null>(null);

  useEffect(() => {
    try {
      const raw = Storage.get<string>(SHORTCUTS_STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as Partial<ShortcutMap>;
      const next = { ...DEFAULT_SHORTCUTS };
      (Object.keys(next) as ShortcutTool[]).forEach((tool) => {
        const normalized = normalizeShortcut(data[tool] || null);
        next[tool] = normalized || DEFAULT_SHORTCUTS[tool];
        if (isBrowserReservedShortcut(next[tool])) {
          next[tool] = DEFAULT_SHORTCUTS[tool];
        }
      });
      setShortcuts(next);
    } catch {
      setShortcuts(DEFAULT_SHORTCUTS);
    }
  }, []);

  const beginCapture = useCallback((tool: ShortcutTool) => {
    setCapturingTool(tool);
  }, []);

  const clearShortcut = useCallback((tool: ShortcutTool) => {
    setShortcuts((prev) => ({
      ...prev,
      [tool]: { ctrl: false, alt: false, shift: false, key: '' },
    }));
  }, []);

  const resetShortcuts = useCallback(() => {
    setShortcuts(DEFAULT_SHORTCUTS);
  }, []);

  /** 快捷键最新值引用，避免 saveShortcuts 依赖 shortcuts 对象引用 */
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  /** 保存快捷键到本地存储，使用 ref 读取最新值，保持回调引用稳定 */
  const saveShortcuts = useCallback(() => {
    Storage.set(SHORTCUTS_STORAGE_KEY, JSON.stringify(shortcutsRef.current));
  }, []);

  /** 捕获快捷键的 useEffect，内联 keydown 逻辑避免依赖外部 useCallback */
  useEffect(() => {
    if (!capturingTool) return;
    /** 内联 keydown 处理函数，避免闭包陷阱和 useEffect 依赖 useCallback */
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const key = String(e.key || '').toLowerCase();
      const sc: ShortcutConfig = {
        ctrl: !!e.ctrlKey,
        alt: !!e.altKey,
        shift: !!e.shiftKey,
        key,
      };
      if (!isValidKey(sc.key)) return;
      if (isBrowserReservedShortcut(sc)) return;
      const normalized = normalizeShortcut(sc);
      if (!normalized) return;
      setShortcuts((prev) => ({
        ...prev,
        [capturingTool]: normalized,
      }));
      setCapturingTool(null);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [capturingTool]);

  const shortcutText = useMemo(() => {
    const out: Record<ShortcutTool, string> = {
      brush: formatShortcut(shortcuts.brush),
      arrow: formatShortcut(shortcuts.arrow),
      ellipse: formatShortcut(shortcuts.ellipse),
      rect: formatShortcut(shortcuts.rect),
      text: formatShortcut(shortcuts.text),
    };
    return out;
  }, [shortcuts]);

  return {
    shortcuts,
    shortcutText,
    capturingTool,
    beginCapture,
    clearShortcut,
    resetShortcuts,
    saveShortcuts,
  };
};

// info 面板本地存储：设置、快捷指令、站点建议词的读写与规范化（对接 chrome.storage.local）
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PanelSettings, PanelSuggestions, Shortcut } from './types';

/** chrome 存储最小面（扩展内无 @types/chrome，就地声明） */
declare const chrome: {
  storage: {
    local: {
      get(keys: string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
    };
    onChanged?: {
      addListener(listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void;
      removeListener(listener: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void;
    };
  };
};

/** 设置键（与后台共享约定） */
export const SETTINGS_KEY = 'yuna.panel.settings';
/** 快捷指令键（后台定时任务读取该键） */
export const SHORTCUTS_KEY = 'yuna.shortcuts';
/** 站点建议词键 */
export const SUGGESTIONS_KEY = 'yuna.panel.suggestions';

/** 默认设置 */
export const DEFAULT_SETTINGS: PanelSettings = {
  theme: 'system',
  defaultCwd: '~',
  newChat: 'panel',
  overlay: { enabled: true },
};

/** 无站点自定义时的默认建议提示词 */
export const DEFAULT_SUGGESTIONS: readonly string[] = ['总结这个页面', '这个页面上有什么可操作的？', '帮我把当前表单填好'];

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 规范设置，缺失字段回落默认值 */
export function normalizeSettings(raw: unknown): PanelSettings {
  if (!isRecord(raw)) {
    return DEFAULT_SETTINGS;
  }
  const overlay = isRecord(raw.overlay) ? raw.overlay : {};
  return {
    theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
    defaultCwd: typeof raw.defaultCwd === 'string' && raw.defaultCwd.trim() !== '' ? raw.defaultCwd : DEFAULT_SETTINGS.defaultCwd,
    newChat: raw.newChat === 'attach' ? 'attach' : 'panel',
    overlay: { enabled: overlay.enabled !== false },
  };
}

/** 判断一项是否为快捷指令 */
function isShortcut(value: unknown): value is Shortcut {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.prompt === 'string' &&
    typeof value.uses === 'number' &&
    typeof value.createdAt === 'number'
  );
}

/** 规范快捷指令列表，丢弃畸形项 */
export function normalizeShortcuts(raw: unknown): Shortcut[] {
  return Array.isArray(raw) ? raw.filter(isShortcut) : [];
}

/** 规范站点建议词：主机名 → 非空提示词列表 */
export function normalizeSuggestions(raw: unknown): PanelSuggestions {
  if (!isRecord(raw)) {
    return {};
  }
  const out: PanelSuggestions = {};
  for (const host of Object.keys(raw)) {
    const prompts = raw[host];
    if (!Array.isArray(prompts)) {
      continue;
    }
    const kept = prompts.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
    if (kept.length > 0) {
      out[host] = kept;
    }
  }
  return out;
}

/** 生成唯一 id（优先 crypto，缺失时回退时间戳） */
export function createId(): string {
  const cryptoApi = (globalThis as unknown as { crypto?: { randomUUID?: () => string } }).crypto;
  if (cryptoApi?.randomUUID) {
    return cryptoApi.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 可选的后台写入回调（连接 worker 端口后注册，用于经端口同步到 worker） */
let workerWriter: ((key: string, value: unknown) => void) | null = null;

/**
 * 注册后台写入回调
 * @param writer 写入函数；传 null 注销
 */
export function setWorkerWriter(writer: ((key: string, value: unknown) => void) | null): void {
  workerWriter = writer;
}

/** 读取单个键 */
async function readKey(key: string): Promise<unknown> {
  try {
    const all = await chrome.storage.local.get([key]);
    return all[key];
  } catch {
    return undefined;
  }
}

/** 写入单个键（本地直接写 + 可选经 worker 端口同步，后者失败不影响本地） */
async function writeKey(key: string, value: unknown): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value });
  } catch {
    // info 写入失败不阻断交互
  }
  if (workerWriter) {
    try {
      workerWriter(key, value);
    } catch {
      // info 后台同步失败不影响本地存储
    }
  }
}

/** 一个存储值的状态、就绪标志与乐观写入口 */
export interface Stored<T> {
  value: T;
  ready: boolean;
  set(next: T | ((prev: T) => T)): void;
}

/** 把一个 chrome.storage.local 键包装为受控状态 */
export function useStored<T>(key: string, normalize: (raw: unknown) => T): Stored<T> {
  const [state, setState] = useState<{ value: T; ready: boolean }>(() => ({ value: normalize(undefined), ready: false }));
  const latest = useRef(state.value);
  latest.current = state.value;

  useEffect(() => {
    let alive = true;
    void readKey(key).then((raw) => {
      if (alive) {
        setState({ value: normalize(raw), ready: true });
      }
    });
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
      if (area !== 'local' || !(key in changes)) {
        return;
      }
      setState({ value: normalize(changes[key].newValue), ready: true });
    };
    const api = chrome.storage.onChanged;
    if (api) {
      api.addListener(onChanged);
    }
    return () => {
      alive = false;
      if (api) {
        api.removeListener(onChanged);
      }
    };
  }, [key, normalize]);

  const set = useCallback(
    (next: T | ((prev: T) => T)): void => {
      const value = typeof next === 'function' ? (next as (prev: T) => T)(latest.current) : next;
      latest.current = value;
      setState({ value, ready: true });
      void writeKey(key, value);
    },
    [key],
  );

  return { value: state.value, ready: state.ready, set };
}

/** 设置存储 */
export function useSettings(): Stored<PanelSettings> {
  return useStored(SETTINGS_KEY, normalizeSettings);
}

/** 快捷指令存储 */
export function useShortcuts(): Stored<Shortcut[]> {
  return useStored(SHORTCUTS_KEY, normalizeShortcuts);
}

/** 站点建议词存储 */
export function useSuggestions(): Stored<PanelSuggestions> {
  return useStored(SUGGESTIONS_KEY, normalizeSuggestions);
}

/** 快捷指令斜杠名称规范化：小写、空格转连字符、仅允许 a-z0-9_- */
export function sanitizeShortcutName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '');
}

/** 快捷指令排序：常用在前，其次新建在前 */
export function sortShortcuts(shortcuts: readonly Shortcut[]): Shortcut[] {
  return [...shortcuts].sort((a, b) => b.uses - a.uses || b.createdAt - a.createdAt);
}

/** 应用主题到文档 */
export function applyTheme(theme: PanelSettings['theme']): void {
  const root = document.documentElement;
  if (theme === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', theme);
  }
}

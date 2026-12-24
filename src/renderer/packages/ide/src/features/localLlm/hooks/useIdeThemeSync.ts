/**
 * 本地模型窗口主题同步：以 IDE 当前外观设置为准，本窗口始终与 IDE 主题保持一致。
 */
import { useEffect } from 'react';
import {
  applyAppearanceSettingsToDom,
  normalizeAppearanceSettings,
} from '../../../../../agent-chat/src/utils/appearanceSettings';
import { getServePort } from '../../../config/setupAxios';

// 主题配色方案
export type LocalLlmColorScheme = 'light' | 'dark';

// 解析结果
export interface ResolvedIdeTheme {
  // 配色模式（light / dark / system）
  colorMode: 'light' | 'dark' | 'system';
  // 实际生效的明暗方案
  effectiveScheme: LocalLlmColorScheme;
}

// 纯函数：根据设置与系统偏好解析实际明暗方案
export function resolveIdeColorScheme(
  ui: Record<string, unknown> | undefined,
  prefersDark: boolean,
): ResolvedIdeTheme {
  const raw = ui?.colorMode;
  const colorMode: ResolvedIdeTheme['colorMode'] =
    raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system';
  const effectiveScheme: LocalLlmColorScheme =
    colorMode === 'system' ? (prefersDark ? 'dark' : 'light') : colorMode;
  return { colorMode, effectiveScheme };
}

// 主进程外观广播通道
const THEME_BROADCAST_CHANNEL = 'yuna-shell:themeMode';
const SETTINGS_BROADCAST_CHANNEL = 'yuna-shell:settingsChanged';

// 最小 IPC 桥接类型
interface LocalLlmIpcBridge {
  on?: (channel: string, listener: (payload?: unknown) => void) => (() => void) | void;
}

// 读取桥接对象
function getIpcBridge(): LocalLlmIpcBridge | null {
  try {
    const electron = (window as unknown as { electron?: { ipcRenderer?: LocalLlmIpcBridge } }).electron;
    return electron?.ipcRenderer ?? null;
  } catch {
    return null;
  }
}

// 将解析后的外观写入根节点
function applyResolvedTheme(ui: Record<string, unknown> | undefined, modeOverride?: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  const mergedUi =
    modeOverride === 'light' || modeOverride === 'dark' || modeOverride === 'system'
      ? { ...(ui ?? {}), colorMode: modeOverride }
      : ui;
  const { effectiveScheme } = resolveIdeColorScheme(
    mergedUi,
    window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false,
  );
  document.documentElement.setAttribute('data-ui-style', 'mac-codex');
  document.documentElement.setAttribute('data-color-scheme', effectiveScheme);
  // 读取归一化设置并写入对应 --void-* 变量（非内置预设写内联变量，内置预设清内联交回样式表）
  const normalized = normalizeAppearanceSettings(mergedUi, effectiveScheme);
  applyAppearanceSettingsToDom(normalized, effectiveScheme);
}

// 同步本地模型窗口到当前 IDE 主题
export function useIdeThemeSync(): void {
  useEffect(() => {
    let active = true;
    // 本地缓存最近一次读取的 ui 设置，供广播即时套用
    let cachedUi: Record<string, unknown> | undefined;
    // 请求序号，旧响应不覆盖新主题
    let seq = 0;

    // 从设置服务拉取最新 IDE 外观并套用
    const pullAndApply = async (modeOverride?: string): Promise<void> => {
      const mySeq = ++seq;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const yunaWinId = new URLSearchParams(window.location.search).get('yunaWinId') ?? '';
          const response = await fetch(`http://127.0.0.1:${getServePort()}/api/ide/settings/rpc`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'get', yunaWinId }),
            signal: controller.signal,
          });
          if (!response.ok || !active || mySeq !== seq) {
            return;
          }
          const payload = (await response.json()) as { settings?: { ui?: Record<string, unknown> } };
          if (!active || mySeq !== seq || !payload.settings?.ui) {
            return;
          }
          cachedUi = payload.settings.ui;
          applyResolvedTheme(cachedUi, modeOverride);
        } finally {
          clearTimeout(timer);
        }
      } catch {
        // 拉取失败保持当前主题不动，下一次触发再同步
      }
    };

    // 主题广播回调：先按广播载荷即时刷新，再拉设置确认最新值
    const onThemeBroadcast = (payload?: unknown): void => {
      const body = (payload ?? {}) as { colorMode?: unknown; ui?: unknown };
      if (body.ui && typeof body.ui === 'object' && !Array.isArray(body.ui)) {
        cachedUi = { ...(cachedUi ?? {}), ...(body.ui as Record<string, unknown>) };
        applyResolvedTheme(
          cachedUi,
          typeof body.colorMode === 'string' ? body.colorMode : undefined,
        );
      } else if (typeof body.colorMode === 'string') {
        applyResolvedTheme(cachedUi, body.colorMode);
      }
      void pullAndApply();
    };

    // 窗口重新获得焦点时同步一次（覆盖从其它窗口切回来的场景）
    const onFocus = (): void => {
      void pullAndApply();
    };

    // 系统深浅色变化时重算
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const onMedia = (): void => {
      applyResolvedTheme(cachedUi);
    };

    // 初次同步
    void pullAndApply();

    // 订阅 IPC 广播（若环境支持返回退订函数则按返回退订，否则退订时忽略）
    const bridge = getIpcBridge();
    const offTheme = bridge?.on?.(THEME_BROADCAST_CHANNEL, onThemeBroadcast);
    const offSettings = bridge?.on?.(SETTINGS_BROADCAST_CHANNEL, () => {
      void pullAndApply();
    });
    window.addEventListener('focus', onFocus);
    media?.addEventListener?.('change', onMedia);

    return () => {
      active = false;
      if (typeof offTheme === 'function') offTheme();
      if (typeof offSettings === 'function') offSettings();
      window.removeEventListener('focus', onFocus);
      media?.removeEventListener?.('change', onMedia);
    };
  }, []);
}

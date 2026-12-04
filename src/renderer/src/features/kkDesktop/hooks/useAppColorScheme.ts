import { useEffect, useState } from 'react';
import { IpcMainKey } from '../../../consts/ipcRenderer';

/** 应用主题方案 */
export type AppColorScheme = 'light' | 'dark';

/** 应用设置持久化键（与主窗口 settings reducer 一致） */
const SETTING_STORAGE_KEY = 'setting';

/** 判断主题方案是否合法 */
const isScheme = (value: unknown): value is AppColorScheme =>
  value === 'light' || value === 'dark';

/** 从持久化设置读取主题（未配置时返回 null 走系统偏好） */
const readStoredScheme = (): AppColorScheme | null => {
  try {
    /** 原始设置文本 */
    const raw = window.localStorage.getItem(SETTING_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    /** 解析后的设置 */
    const parsed = JSON.parse(raw) as { person?: { theme?: unknown } };
    /** 用户主题字段 */
    const theme = parsed.person?.theme;
    return isScheme(theme) ? theme : null;
  } catch {
    return null;
  }
};

/** 读取系统深浅色偏好 */
const readSystemScheme = (): AppColorScheme =>
  window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';

/** 解析当前应使用的主题方案 */
export const resolveAppColorScheme = (): AppColorScheme =>
  readStoredScheme() ?? readSystemScheme();

/** 主题方案对应的样式类名 */
export const themeClassNameForScheme = (scheme: AppColorScheme): string =>
  scheme === 'dark' ? 'theme-dark' : 'theme-white';

/** 将主题方案写入根节点（yuna 令牌与主题类共同依赖） */
export const applyAppColorScheme = (scheme: AppColorScheme): void => {
  document.documentElement.setAttribute('data-color-scheme', scheme);
  document.body.dataset.theme = scheme;
};

/** 从 IPC 负载读取主题方案（兼容单对象与数组参数） */
const readSchemeFromPayload = (payload: unknown): AppColorScheme | null => {
  /** 首个负载值 */
  const candidate = Array.isArray(payload) ? payload[0] : payload;
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  /** 负载中的主题字段 */
  const scheme = (candidate as { scheme?: unknown }).scheme;
  return isScheme(scheme) ? scheme : null;
};

/**
 * 订阅应用主题：本地持久化首帧 + 主进程 IPC 实时下发 + storage 跨窗口兜底
 */
export const useAppColorScheme = (): AppColorScheme => {
  /** 当前主题方案 */
  const [scheme, setScheme] = useState<AppColorScheme>(resolveAppColorScheme);

  useEffect(() => {
    /** 重新解析本地设置与系统偏好 */
    const sync = (): void => {
      setScheme(resolveAppColorScheme());
    };
    /** 主进程主题下发 */
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.PetDesktopTheme,
      (payload) => {
        const next = readSchemeFromPayload(payload);
        if (next) {
          setScheme(next);
        }
      },
    );
    /** 跨窗口设置变化 */
    const handleStorage = (event: StorageEvent): void => {
      if (event.key === SETTING_STORAGE_KEY) {
        sync();
      }
    };
    /** 系统偏好变化（设置未显式指定浅深时生效） */
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    media?.addEventListener('change', sync);
    window.addEventListener('storage', handleStorage);
    window.electron?.ipcRenderer.sendMessage(IpcMainKey.PetDesktopThemeSync, []);
    return () => {
      unsubscribe?.();
      media?.removeEventListener('change', sync);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  return scheme;
};

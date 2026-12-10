// info 桌宠主题桥：缓存主窗口主题，并在主题变化/桌宠订阅时下发给桌宠窗口
import { ipcMain, type BrowserWindow, type WebContents } from 'electron';
import { IpcMainKey } from '../../consts';

/** 桌宠主题方案 */
export type PetThemeScheme = 'light' | 'dark';

/** 当前主题方案（主窗口未上报前按深色兜底） */
let currentScheme: PetThemeScheme = 'dark';

/** 桌宠窗口读取器（窗口创建/销毁时由窗口模块注入） */
let windowGetter: (() => BrowserWindow | null) | null = null;

/** 全部桌宠窗口提供者（多窗口广播；由窗口模块注入） */
let windowsProvider: (() => Iterable<BrowserWindow>) | null = null;

/** IPC 是否已注册（幂等） */
let registered = false;

/** 判断是否为合法主题方案 */
const isScheme = (value: unknown): value is PetThemeScheme =>
  value === 'light' || value === 'dark';

/** 从 IPC 负载中读取主题方案（兼容单对象与数组参数） */
const readSchemeFromPayload = (payload: unknown): PetThemeScheme | null => {
  /** 首个负载值 */
  const candidate = Array.isArray(payload) ? payload[0] : payload;
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }
  /** 负载中的主题字段 */
  const scheme = (candidate as { scheme?: unknown }).scheme;
  return isScheme(scheme) ? scheme : null;
};

/** 向指定页面下发当前主题 */
const sendScheme = (webContents: WebContents): void => {
  if (webContents.isDestroyed()) {
    return;
  }
  webContents.send(IpcMainKey.PetDesktopTheme, { scheme: currentScheme });
};

/** 注册主题 IPC（应用启动时调用一次） */
export const registerPetThemeIpc = (): void => {
  if (registered) {
    return;
  }
  registered = true;
  ipcMain.on(IpcMainKey.PetDesktopTheme, (_event, payload: unknown) => {
    /** 主窗口上报的主题方案 */
    const scheme = readSchemeFromPayload(payload);
    if (!scheme) {
      return;
    }
    currentScheme = scheme;
    /** 全部桌宠窗口存在时立即同步（多窗口广播；回退主实例读取器） */
    const windows = windowsProvider ? [...windowsProvider()] : [];
    if (windows.length > 0) {
      for (const win of windows) {
        if (win && !win.isDestroyed()) {
          sendScheme(win.webContents);
        }
      }
    } else {
      const win = windowGetter?.();
      if (win && !win.isDestroyed()) {
        sendScheme(win.webContents);
      }
    }
  });
  ipcMain.on(IpcMainKey.PetDesktopThemeSync, (event) => {
    sendScheme(event.sender);
  });
};

/** 注入桌宠窗口读取器（窗口创建时注册，销毁时置空） */
export const setPetThemeWindowGetter = (
  getter: (() => BrowserWindow | null) | null,
): void => {
  windowGetter = getter;
};

/** 注入全部桌宠窗口提供者（多窗口主题广播） */
export const setPetThemeWindowsProvider = (
  provider: (() => Iterable<BrowserWindow>) | null,
): void => {
  windowsProvider = provider;
};

/** 读取当前主题方案 */
export const getPetThemeScheme = (): PetThemeScheme => currentScheme;

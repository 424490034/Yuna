import { BrowserWindow } from 'electron';
import type { YunaWindowSurface } from './yunaAppWindow';

/** yuna 托盘命令广播通道（渲染层 subscribeTrayCommand 消费） */
export const YUNA_SHELL_TRAY_COMMAND_CHANNEL = 'yuna-shell:trayCommand';

/** 托盘命令类型（新建会话/打开设置） */
type TrayCommand = 'newThread' | 'openSettings';

/**
 * 定位主 yuna 窗口：优先 agent 布局窗，回退 editor，再回退任意 host 窗
 * 复用窗口注册表：通过广播通道所在模块访问 entriesByYunaId 的公开查询接口
 */
const getMainYunaWindow = (): BrowserWindow | null => {
  // info 经 export 的按 id 查询无法枚举，这里改为遍历 BrowserWindow 列表按标题判定
  const windows = BrowserWindow.getAllWindows().filter(
    (win) => !win.isDestroyed(),
  );
  const isYunaWindow = (win: BrowserWindow): boolean =>
    win.webContents.getURL().includes('/packages/ide/ide.html');
  const yunaWindows = windows.filter(isYunaWindow);
  if (yunaWindows.length === 0) {
    return null;
  }
  // info 按 URL query surface 优先 agent，其次 editor，最后任意
  const pickBySurface = (surface: YunaWindowSurface): BrowserWindow | null => {
    for (const win of yunaWindows) {
      const url = new URL(win.webContents.getURL());
      if (url.searchParams.get('surface') === surface) {
        return win;
      }
    }
    return null;
  };
  return (
    pickBySurface('agent') ?? pickBySurface('editor') ?? yunaWindows[0] ?? null
  );
};

/** 确保存在可用的主 yuna 窗口（无则返回 null，不主动创建——宿主窗口由宿主生命周期管理） */
const showMainYunaWindow = (): BrowserWindow | null => {
  const win = getMainYunaWindow();
  if (!win) {
    return null;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
  return win;
};

/** 向主窗口广播托盘命令（窗口加载中则等 did-finish-load 再发） */
export const sendTrayCommand = (command: TrayCommand): void => {
  const win = showMainYunaWindow();
  if (!win) {
    return;
  }
  win.webContents.once('did-finish-load', () => {
    if (!win.isDestroyed()) {
      win.webContents.send(YUNA_SHELL_TRAY_COMMAND_CHANNEL, { command });
    }
  });
  if (!win.webContents.isLoading()) {
    win.webContents.send(YUNA_SHELL_TRAY_COMMAND_CHANNEL, { command });
  }
};

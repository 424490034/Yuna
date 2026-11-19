import { Menu, BrowserWindow, MenuItemConstructorOptions, ipcMain } from 'electron';
import { IpcMainKey } from './consts';
import {
  EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  type DownloadCommandContext,
  type DownloadCommandStatePayload,
} from '../shared/download/commands';
import {
  buildDarwinTemplate,
  buildDefaultTemplate,
  type DownloadMenuIngress,
} from './downloadApplicationMenu';

export default class MenuBuilder {
  mainWindow: BrowserWindow;
  /** 命令状态 */
  private commandState: DownloadCommandStatePayload = {
    bindings: {},
    context: EMPTY_DOWNLOAD_COMMAND_CONTEXT,
  };
  /** 已注册命令状态通道 */
  private commandChannelBound = false;

  constructor(mainWindow: BrowserWindow) {
    this.mainWindow = mainWindow;
    this.bindCommandStateChannel();
  }

  /**
   * 构建并应用应用菜单
   * @returns 应用菜单
   */
  buildMenu(): Menu {
    if (
      (process as unknown as NodeJS.Process).env.NODE_ENV === 'development' ||
      (process as unknown as NodeJS.Process).env.DEBUG_PROD === 'true'
    ) {
      this.setupDevelopmentEnvironment();
    }
    return this.rebuildMenu();
  }

  /**
   * 绑定渲染进程命令状态同步
   */
  private bindCommandStateChannel(): void {
    if (
      this.commandChannelBound ||
      !ipcMain ||
      typeof ipcMain.on !== 'function'
    ) {
      return;
    }
    this.commandChannelBound = true;
    ipcMain.on(IpcMainKey.DownloadCenterCommandState, (_event, payload) => {
      this.applyCommandState(payload);
    });
  }

  /**
   * 应用命令状态并重建菜单
   * @param payload 命令状态
   */
  applyCommandState(payload: unknown): void {
    if (!payload || typeof payload !== 'object') {
      return;
    }
    const candidate = payload as { bindings?: unknown; context?: unknown };
    const bindings: Record<string, string | null> = {};
    if (candidate.bindings && typeof candidate.bindings === 'object') {
      Object.entries(candidate.bindings as Record<string, unknown>).forEach(
        ([commandId, value]) => {
          if (value === null || typeof value === 'string') {
            bindings[commandId] = value;
          }
        },
      );
    }
    const context = {
      ...EMPTY_DOWNLOAD_COMMAND_CONTEXT,
      ...(candidate.context && typeof candidate.context === 'object'
        ? (candidate.context as Partial<DownloadCommandContext>)
        : {}),
    };
    this.commandState = { bindings, context };
    this.rebuildMenu();
  }

  /**
   * 重建应用菜单
   * @returns 应用菜单
   */
  private rebuildMenu(): Menu {
    const menu = Menu.buildFromTemplate(this.buildTemplate()) as unknown as Menu;
    Menu.setApplicationMenu(menu);
    return menu;
  }

  /**
   * 构建菜单模板
   * @returns 菜单模板
   */
  private buildTemplate(): MenuItemConstructorOptions[] {
    const options = {
      bindings: this.commandState.bindings,
      context: this.commandState.context,
      sendIngress: (payload: DownloadMenuIngress) => this.sendIngress(payload),
    };
    return (process as unknown as NodeJS.Process).platform === 'darwin'
      ? buildDarwinTemplate(options)
      : buildDefaultTemplate(options);
  }

  setupDevelopmentEnvironment(): void {
    this.mainWindow.webContents.on('context-menu', (_, props) => {
      const { x, y } = props;

      Menu.buildFromTemplate([
        {
          label: '检查元素',
          click: () => {
            this.mainWindow.webContents.inspectElement(x, y);
          },
        },
      ]).popup({ window: this.mainWindow });
    });
  }

  /**
   * 向下载中心发送入口事件
   * @param payload 入口载荷
   */
  private sendIngress(payload: DownloadMenuIngress): void {
    if (this.mainWindow.isDestroyed()) {
      return;
    }
    this.mainWindow.show();
    this.mainWindow.focus();
    this.mainWindow.webContents.send(IpcMainKey.DownloadCenterIngress, payload);
  }

  buildDarwinTemplate = (): MenuItemConstructorOptions[] =>
    buildDarwinTemplate({
      bindings: this.commandState.bindings,
      context: this.commandState.context,
      sendIngress: (payload) => this.sendIngress(payload),
    });

  buildDefaultTemplate = (): MenuItemConstructorOptions[] =>
    buildDefaultTemplate({
      bindings: this.commandState.bindings,
      context: this.commandState.context,
      sendIngress: (payload) => this.sendIngress(payload),
    });
}

import {
  Menu,
  BrowserWindow,
  MenuItemConstructorOptions,
  app,
  shell,
} from 'electron';
import { IpcMainKey } from './consts';

/** 下载中心系统入口载荷 */
type DownloadCenterIngress =
  | { kind: 'navigate'; navKey: 'downloads' | 'settings' }
  | { kind: 'add'; mode: 'links' | 'torrent' };

export default class MenuBuilder {
  mainWindow: BrowserWindow;

  constructor(mainWindow: BrowserWindow) {
    this.mainWindow = mainWindow;
  }

  buildMenu(): Menu {
    if (
      (process as unknown as NodeJS.Process).env.NODE_ENV === 'development' ||
      (process as unknown as NodeJS.Process).env.DEBUG_PROD === 'true'
    ) {
      this.setupDevelopmentEnvironment();
    }

    const template =
      (process as unknown as NodeJS.Process).platform === 'darwin'
        ? this.buildDarwinTemplate()
        : this.buildDefaultTemplate();

    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);

    return menu;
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
  private sendIngress(payload: DownloadCenterIngress): void {
    if (this.mainWindow.isDestroyed()) {
      return;
    }
    this.mainWindow.show();
    this.mainWindow.focus();
    this.mainWindow.webContents.send(IpcMainKey.DownloadCenterIngress, payload);
  }

  /**
   * 构建文件菜单
   * @returns 菜单项
   */
  private buildFileMenu(): MenuItemConstructorOptions {
    return {
      label: '文件',
      submenu: [
        {
          label: '新建下载',
          accelerator: 'CmdOrCtrl+N',
          click: () => this.sendIngress({ kind: 'add', mode: 'links' }),
        },
        {
          label: '打开种子文件',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => this.sendIngress({ kind: 'add', mode: 'torrent' }),
        },
        { type: 'separator' },
        {
          label: '下载中心',
          accelerator: 'CmdOrCtrl+1',
          click: () => this.sendIngress({ kind: 'navigate', navKey: 'downloads' }),
        },
        {
          label: '设置',
          accelerator: 'CmdOrCtrl+,',
          click: () => this.sendIngress({ kind: 'navigate', navKey: 'settings' }),
        },
        { type: 'separator' },
        { role: 'close', label: '关闭窗口' },
        { role: 'quit', label: '退出' },
      ],
    };
  }

  /**
   * 构建编辑菜单
   * @returns 菜单项
   */
  private buildEditMenu(): MenuItemConstructorOptions {
    return {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    };
  }

  /**
   * 构建视图菜单
   * @returns 菜单项
   */
  private buildViewMenu(): MenuItemConstructorOptions {
    return {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'forceReload', label: '强制重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
      ],
    };
  }

  /**
   * 构建窗口菜单
   * @returns 菜单项
   */
  private buildWindowMenu(): MenuItemConstructorOptions {
    const isDarwin =
      (process as unknown as NodeJS.Process).platform === 'darwin';
    return {
      label: '窗口',
      submenu: isDarwin
        ? [
            { role: 'minimize', label: '最小化' },
            { role: 'zoom', label: '缩放' },
            { type: 'separator' },
            { role: 'front', label: '前置全部窗口' },
          ]
        : [
            { role: 'minimize', label: '最小化' },
            { role: 'close', label: '关闭' },
          ],
    };
  }

  /**
   * 构建帮助菜单
   * @returns 菜单项
   */
  private buildHelpMenu(): MenuItemConstructorOptions {
    return {
      label: '帮助',
      submenu: [
        {
          label: '下载中心文档',
          click: () => {
            void shell.openExternal('https://github.com/424490034/yuan-platform');
          },
        },
        {
          label: '关于 Yuna',
          click: () => {
            app.showAboutPanel();
          },
        },
      ],
    };
  }

  buildDarwinTemplate = (): MenuItemConstructorOptions[] => {
    return [
      {
        label: app.name,
        submenu: [
          { role: 'about', label: `关于 ${app.name}` },
          { type: 'separator' },
          { role: 'services', label: '服务' },
          { type: 'separator' },
          { role: 'hide', label: '隐藏' },
          { role: 'hideOthers', label: '隐藏其他' },
          { role: 'unhide', label: '全部显示' },
          { type: 'separator' },
          { role: 'quit', label: '退出' },
        ],
      },
      this.buildFileMenu(),
      this.buildEditMenu(),
      this.buildViewMenu(),
      this.buildWindowMenu(),
      this.buildHelpMenu(),
    ];
  };

  buildDefaultTemplate = (): MenuItemConstructorOptions[] => {
    return [
      this.buildFileMenu(),
      this.buildEditMenu(),
      this.buildViewMenu(),
      this.buildWindowMenu(),
      this.buildHelpMenu(),
    ];
  };
}

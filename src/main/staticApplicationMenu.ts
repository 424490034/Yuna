import { app, shell, type MenuItemConstructorOptions } from 'electron';

/** 构建编辑菜单 @returns 菜单项 */
export const buildEditMenu = (): MenuItemConstructorOptions => ({
  label: '编辑',
  submenu: [
    { role: 'undo', label: '撤销' },
    { role: 'redo', label: '重做' },
    { type: 'separator' },
    { role: 'cut', label: '剪切' },
    { role: 'copy', label: '复制', registerAccelerator: false },
    { role: 'paste', label: '粘贴' },
    { role: 'selectAll', label: '全选', registerAccelerator: false },
  ],
});

/** 构建窗口菜单 @returns 菜单项 */
export const buildWindowMenu = (): MenuItemConstructorOptions => ({
  label: '窗口',
  submenu:
    (process as unknown as NodeJS.Process).platform === 'darwin'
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
});

/** 构建帮助菜单 @returns 菜单项 */
export const buildHelpMenu = (): MenuItemConstructorOptions => ({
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
});

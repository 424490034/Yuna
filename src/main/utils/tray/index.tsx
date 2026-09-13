/* eslint-disable no-console */
import { Menu, Tray, BrowserWindow, app } from 'electron';
import { isDevelopment, prod_main } from '../../config/config';
import { ElectronControlModel } from '../nodeServer/store/electron/control';
import { ElectronControlKey } from '../nodeServer/types/electron/control';
import {
  closeWallpaper,
  initThumbarMenus,
  openDesktopWindow,
  initGameModeCheck,
  stopGameModeCheck,
} from '../desktopWindow';
import { getProjectTray } from './projectTray';
import { getDesktopLnkTray } from './desktopLnkTray';
import { getWallpaperTray } from './wallpaperTray';
import { IpcMainKey } from '../../consts';
import { getComputerTray } from './myComputerTray';
import { RESOURCES_PATH } from '../../main';
import { clearThumbarMenus } from '../thumbarFolder';
import {
  closeShotScreenWin,
  openShotScreenWin,
} from '../routerWin/screenshot/win';
import {
  closeRecorderFullScreenWin,
  openRecorderFullScreenWin,
} from '../routerWin/recorderFullScreen/win';
import { openIdeWin, openIdeWinForDebug } from '../routerWin/ide/win';
import { sendTrayCommand } from '../routerWin/ide/yunaAppTray';

let tray: Tray | null = null,
  globalMainWindow: BrowserWindow | null = null;

type HandleRegisterTrayProps = {
  mainWindow: BrowserWindow;
  assetsPath: string;
  isBasics?: boolean;
};

export const handleRegisterTray = async ({
  mainWindow,
  assetsPath,
  isBasics = false,
}: HandleRegisterTrayProps) => {
  if (tray) {
    tray.destroy();
  }
  globalMainWindow = mainWindow;
  // Windows 使用 ico 格式图标，其他平台使用 png 格式
  const trayIconPath =
    process.platform === 'win32'
      ? `${assetsPath}/icon.ico`
      : `${assetsPath}/icon.png`;
  tray = new Tray(trayIconPath);
  tray.on('click', () => {
    if (mainWindow.isVisible()) {
      clearThumbarMenus();
      mainWindow.hide();
    } else {
      mainWindow.setSize(prod_main.width, prod_main.height);
      mainWindow.show();
      setTimeout(() => {
        initThumbarMenus();
      }, 500);
    }
  });

  const autoStart = {
    type: 'checkbox',
    label: ' 开机启动 ',
    checked: app.getLoginItemSettings().openAtLogin,
    click: function () {
      if (!app.isPackaged) {
        app.setLoginItemSettings({
          openAtLogin: !app.getLoginItemSettings().openAtLogin,
          path: (process as unknown as NodeJS.Process).execPath,
          args: ['--openAsHidden'],
        });
      } else {
        app.setLoginItemSettings({
          openAtLogin: !app.getLoginItemSettings().openAtLogin,
          args: ['--openAsHidden'],
        });
      }
    },
  };

  const openWallpaper = {
    type: 'checkbox',
    label: '乐享壁纸',
    checked: ElectronControlModel.query(
      ElectronControlKey.IsOpenVideoWallPaper,
    ),
    click: () => {
      const isOpenVideoWallPaper = ElectronControlModel.query(
        ElectronControlKey.IsOpenVideoWallPaper,
      );
      if (isOpenVideoWallPaper) {
        closeWallpaper(() => {
          mainWindow.webContents.send(
            IpcMainKey.WallpaperPostToMainRefreshControl,
          );
        });
      } else {
        openDesktopWindow();
      }
    },
  };

  const openGameMode = {
    type: 'checkbox',
    label: '壁纸性能模式',
    checked: ElectronControlModel.query(ElectronControlKey.IsOpenGameMode),
    click: () => {
      const isOpenGameMode = ElectronControlModel.query(
        ElectronControlKey.IsOpenGameMode,
      );

      ElectronControlModel.update({
        isOpenGameMode: !isOpenGameMode,
      });

      stopGameModeCheck();
      initGameModeCheck();

      refreshTrayRegister(isBasics);
    },
  };

  const computerList = await getComputerTray();

  // info IDE 子菜单：并入主托盘的原 IDE 独立托盘内容（退出复用主托盘全局退出，不再重复）
  const ideMenu: Electron.MenuItemConstructorOptions = {
    label: ' IDE ',
    submenu: [
      {
        label: '打开 Yuna IDE',
        click: () => {
          openIdeWin();
        },
      },
      {
        label: '新建对话',
        click: () => {
          sendTrayCommand('newThread');
        },
      },
      {
        label: '打开设置',
        click: () => {
          sendTrayCommand('openSettings');
        },
      },
    ],
  };

  const windowConfig = [
    {
      type: 'separator',
    },
    {
      label: ' 窗口 ',
      submenu: [
        {
          label: 'IDE',
          click: () => {
            openIdeWin();
          },
        },
        // info 开发环境专属：打开 IDE 窗口并自动附上 DevTools，便于调试
        ...(isDevelopment
          ? [
              {
                label: 'IDE 调试',
                click: () => {
                  openIdeWinForDebug();
                },
              },
            ]
          : []),
        {
          label: '录屏',
          click: () => {
            openRecorderFullScreenWin();
          },
        },
        {
          label: '关闭录屏',
          click: () => {
            closeRecorderFullScreenWin();
          },
        },
        {
          label: '截图',
          click: () => {
            openShotScreenWin();
          },
        },
        {
          label: '关闭截图',
          click: () => {
            closeShotScreenWin();
          },
        },
      ].filter(Boolean) as Array<
        Electron.MenuItemConstructorOptions | Electron.MenuItem
      >,
    },
    ...computerList,
    {
      label: ' debug模式 ',
      click: () => {
        try {
          if (!mainWindow || mainWindow.isDestroyed()) {
            console.error('[Tray] 主窗口不存在或已被销毁');
            return;
          }
          const webContents = mainWindow.webContents;
          if (!webContents || webContents.isDestroyed()) {
            console.error('[Tray] webContents 不存在或已被销毁');
            return;
          }
          console.log('[Tray] 打开开发者工具，窗口状态:', {
            isVisible: mainWindow.isVisible(),
            isFocused: mainWindow.isFocused(),
          });
          webContents.openDevTools();
        } catch (error) {
          console.error('[Tray] 打开开发者工具失败:', error);
        }
      },
    },
    {
      label: ' 退出 ',
      click: () => {
        app.quit();
      },
    },
  ];

  if (isBasics) {
    const contextMenu = Menu.buildFromTemplate([
      autoStart,
      openWallpaper,
      openGameMode,
      ideMenu,
      ...windowConfig,
    ] as Array<Electron.MenuItemConstructorOptions | Electron.MenuItem>);

    tray.setToolTip('Yuna');
    tray.setContextMenu(contextMenu);
    Menu.setApplicationMenu(contextMenu);

    return tray;
  }

  const projectList = await getProjectTray(mainWindow);

  const desktopList = await getDesktopLnkTray();

  const wallpaperList = await getWallpaperTray();

  const contextMenu = Menu.buildFromTemplate([
    ...desktopList,
    ...wallpaperList,
    ...projectList,
    autoStart,
    openWallpaper,
    ideMenu,
    {
      type: 'separator',
    },
    openGameMode,
    ...windowConfig,
  ] as Array<Electron.MenuItemConstructorOptions | Electron.MenuItem>);
  tray.setToolTip('Yuna');
  tray.setContextMenu(contextMenu);
  Menu.setApplicationMenu(contextMenu);

  return tray;
};

export async function refreshTrayRegister(isBasics = false) {
  if (globalMainWindow) {
    tray = await handleRegisterTray({
      mainWindow: globalMainWindow,
      assetsPath: RESOURCES_PATH,
      isBasics,
    });
  }
}

export async function destroyTray() {
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

/* eslint-disable no-console */
import { Menu, Tray, BrowserWindow, app, nativeTheme } from 'electron';
import { isDevelopment, prod_main } from '../../config/config';
import {
  getAppSettingsSnapshot,
  getOpenAtLogin,
  toggleOpenAtLogin,
} from '../appSettings/runtime';
import type { TrayTheme } from '../appSettings/config';
import {
  getTraySpeedText,
  registerTraySpeedSink,
} from './status';

export { setTraySpeedText } from './status';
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
import { getPetDesktopStateSnapshot } from '../petDesktop/petDesktopStateCache';
import {
  buildPetTrayMenuItems,
  type PetTrayMenuActionId,
} from './petTray/menu';

let tray: Tray | null = null,
  globalMainWindow: BrowserWindow | null = null;

// info 托盘主题与系统主题监听
let trayTheme: TrayTheme = 'auto';
let trayThemeListener: (() => void) | null = null;

// info 解析托盘图标路径
const resolveTrayIconPath = (
  assetsPath: string,
  theme: TrayTheme,
): string => {
  const useLightIcon =
    theme === 'dark' || (theme === 'auto' && nativeTheme.shouldUseDarkColors);
  if (useLightIcon) {
    return `${assetsPath}/icon_white.png`;
  }
  return process.platform === 'win32'
    ? `${assetsPath}/icon.ico`
    : `${assetsPath}/icon.png`;
};

// info 应用托盘主题
export const applyTrayTheme = (
  theme: TrayTheme,
  assetsPath: string = RESOURCES_PATH,
) => {
  trayTheme = theme;
  if (tray && !tray.isDestroyed()) {
    tray.setImage(resolveTrayIconPath(assetsPath, theme));
  }
};

// info 应用托盘速度文本
const applyTraySpeedText = (text: string) => {
  if (!tray || tray.isDestroyed()) {
    return;
  }
  tray.setToolTip(text ? `下载速度 ${text}` : 'Yuna');
  if (process.platform === 'darwin') {
    tray.setTitle(text ? ` ${text}` : '');
  }
};

// info 完整菜单重试次数上限
const TRAY_RETRY_MAX = 3;
// info 重试延迟基数（毫秒），按 2s/4s/8s 递增
const TRAY_RETRY_BASE_DELAY = 2000;

// info 延迟指定毫秒
const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

type HandleRegisterTrayProps = {
  mainWindow: BrowserWindow;
  assetsPath: string;
  isBasics?: boolean;
};

// info 托盘代际标识，托盘重建后使旧的重试任务失效
let trayGeneration = 0;

// info 托盘刷新防抖定时器（桌宠状态变化高频上报时只重建一次）
let trayRefreshTimer: ReturnType<typeof setTimeout> | null = null;

// info 防抖刷新主托盘菜单（桌宠可见/睡眠状态变化后调用）
export const scheduleTrayRefresh = (): void => {
  if (trayRefreshTimer) {
    return;
  }
  trayRefreshTimer = setTimeout(() => {
    trayRefreshTimer = null;
    void refreshTrayRegister();
  }, 250);
};

// info 读取桌宠窗口（与 petIdeEventBridge 的全局窗口注册保持一致）
const readPetWindow = (): BrowserWindow | null => {
  const shared = (globalThis as Record<string, unknown>).__yunaPetWindow__;
  if (!shared || typeof shared !== 'object') {
    return null;
  }
  const getWindow = (shared as { get?: () => BrowserWindow | null }).get;
  if (typeof getWindow !== 'function') {
    return null;
  }
  const win = getWindow();
  return win && !win.isDestroyed() ? win : null;
};

// info 读取桌宠主实例是否睡眠中
const readPetSleeping = (): boolean => {
  const { instances } = getPetDesktopStateSnapshot();
  const main = instances.find((item) => item.id === 'main') ?? instances[0];
  return main?.sleeping === true;
};

// info 执行桌宠托盘动作（按需加载窗口模块，避免托盘启动即拉起桌宠依赖）
const runPetTrayAction = (id: PetTrayMenuActionId): void => {
  void import('../routerWin/kkDesktop/win')
    .then((petWin) => {
      if (id === 'toggleVisible') {
        if (petWin.getKKDesktopStatus().visible) {
          petWin.hideKKDesktopWin();
        } else {
          petWin.showKKDesktopWin();
        }
      } else if (id === 'toggleSleep') {
        petWin.sendPetTrayAction('sleep');
      } else if (id === 'home') {
        petWin.sendPetTrayAction('home');
      } else {
        petWin.closeKKDesktopWin();
      }
      // info 窗口事件可能异步到达，这里兜底刷新一次文案
      scheduleTrayRefresh();
    })
    .catch(() => undefined);
};

// info 构建「桌面宠物」子菜单（挂在主托盘 IDE 下）
const buildPetTraySubmenu = (): Electron.MenuItemConstructorOptions => {
  const win = readPetWindow();
  const exists = Boolean(win);
  const nodes = buildPetTrayMenuItems({
    visible: win?.isVisible() ?? false,
    sleeping: readPetSleeping(),
  });
  return {
    label: '桌面宠物',
    submenu: nodes.map((node) => {
      if (node.kind === 'separator') {
        return { type: 'separator' };
      }
      return {
        label: node.label,
        enabled: node.id === 'toggleVisible' || exists,
        click: () => {
          runPetTrayAction(node.id);
        },
      };
    }),
  };
};

// info 构建托盘静态菜单项（动态数据源失败时的兜底内容也来自这里）
const buildMenuParts = (
  mainWindow: BrowserWindow,
  isBasics: boolean,
  computerList: Electron.MenuItemConstructorOptions[] = [],
) => {
  // info 开机启动开关
  const autoStart = {
    type: 'checkbox',
    label: ' 开机启动 ',
    checked: getOpenAtLogin(),
    click: function () {
      // info 统一走应用设置运行时，保证菜单与设置页状态一致
      toggleOpenAtLogin();
    },
  };

  // info 乐享壁纸开关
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

  // info 壁纸性能模式开关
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

  // info IDE 子菜单：并入主托盘的原 IDE 独立托盘内容（退出复用主托盘全局退出，不再重复）
  const ideMenu: Electron.MenuItemConstructorOptions = {
    label: ' IDE ',
    submenu: [
      {
        label: '打开 coding agent',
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
      {
        type: 'separator',
      },
      buildPetTraySubmenu(),
    ],
  };

  // info 窗口与系统操作菜单（computerList 仅完整菜单传入）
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

  return { autoStart, openWallpaper, openGameMode, ideMenu, windowConfig };
};

// info 组装完整托盘菜单（含全部动态数据源），任一数据源失败则整体抛错由外层重试
const buildFullContextMenu = async (
  mainWindow: BrowserWindow,
  isBasics: boolean,
): Promise<Electron.Menu> => {
  // info 我的电脑展示开关（读取注册表，可能失败）
  const computerList = await getComputerTray();
  const { autoStart, openWallpaper, openGameMode, ideMenu, windowConfig } =
    buildMenuParts(mainWindow, isBasics, computerList);

  // info 基础模式菜单
  if (isBasics) {
    return Menu.buildFromTemplate([
      autoStart,
      openWallpaper,
      openGameMode,
      ideMenu,
      ...windowConfig,
    ] as Array<Electron.MenuItemConstructorOptions | Electron.MenuItem>);
  }

  // info 项目菜单（读取项目配置，可能失败）
  const projectList = await getProjectTray(mainWindow);

  // info 桌面快捷方式菜单（读取缓存并排序，可能失败）
  const desktopList = await getDesktopLnkTray();

  // info 壁纸控制菜单
  const wallpaperList = await getWallpaperTray();

  return Menu.buildFromTemplate([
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
};

// info 判断托盘是否仍有效（未被重建或销毁）
const isTrayAlive = (generation: number): boolean =>
  generation === trayGeneration && !!tray && !tray.isDestroyed();

// info 加载完整托盘菜单：失败后按递增间隔重试，超出上限停止并保留兜底菜单
const loadFullContextMenu = async (
  generation: number,
  mainWindow: BrowserWindow,
  isBasics: boolean,
): Promise<void> => {
  for (let attempt = 0; attempt <= TRAY_RETRY_MAX; attempt++) {
    try {
      // info 组装完整菜单（含动态数据源）
      const fullMenu = await buildFullContextMenu(mainWindow, isBasics);
      // info 托盘已被重建或销毁，放弃挂载
      if (!isTrayAlive(generation)) return;
      tray?.setContextMenu(fullMenu);
      Menu.setApplicationMenu(fullMenu);
      console.log(
        `[Tray] 完整菜单挂载成功（第 ${attempt + 1} 次尝试）isBasics=${isBasics}`,
      );
      return;
    } catch (error) {
      // info 记录组装失败原因
      console.error(
        `[Tray] 完整菜单组装失败（第 ${attempt + 1} 次尝试）:`,
        error,
      );
      // info 超出重试上限，保留兜底菜单并停止
      if (attempt >= TRAY_RETRY_MAX) return;
      // info 按递增间隔（2s/4s/8s）延迟后重试
      await delay(TRAY_RETRY_BASE_DELAY * Math.pow(2, attempt));
      // info 等待期间托盘已被重建或销毁，停止重试
      if (!isTrayAlive(generation)) return;
    }
  }
};

export const handleRegisterTray = async ({
  mainWindow,
  assetsPath,
  isBasics = false,
}: HandleRegisterTrayProps) => {
  // info 更新代际标识，使旧托盘实例的重试任务失效
  trayGeneration += 1;
  const generation = trayGeneration;

  // info 销毁旧托盘
  if (tray) {
    tray.destroy();
  }
  globalMainWindow = mainWindow;
  // info 按配置解析托盘主题，自动模式跟随系统
  trayTheme = getAppSettingsSnapshot().trayTheme;
  const trayIconPath = resolveTrayIconPath(assetsPath, trayTheme);
  tray = new Tray(trayIconPath);
  registerTraySpeedSink(applyTraySpeedText);
  applyTraySpeedText(getTraySpeedText());

  // info 监听系统主题变化，仅自动模式刷新图标
  if (trayThemeListener) {
    nativeTheme.removeListener('updated', trayThemeListener);
  }
  trayThemeListener = () => {
    if (trayTheme !== 'auto') {
      return;
    }
    if (tray && !tray.isDestroyed()) {
      tray.setImage(resolveTrayIconPath(assetsPath, trayTheme));
    }
  };
  nativeTheme.on('updated', trayThemeListener);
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

  // info 构建静态菜单项（不含任何动态数据源）
  const staticParts = buildMenuParts(mainWindow, isBasics);

  // info 兜底菜单：仅静态项，保证托盘右键立即可用
  const fallbackMenu = Menu.buildFromTemplate(
    (
      isBasics
        ? [
            staticParts.autoStart,
            staticParts.openWallpaper,
            staticParts.openGameMode,
            staticParts.ideMenu,
            ...staticParts.windowConfig,
          ]
        : [
            staticParts.autoStart,
            staticParts.openWallpaper,
            staticParts.ideMenu,
            {
              type: 'separator',
            },
            staticParts.openGameMode,
            ...staticParts.windowConfig,
          ]
    ) as Array<Electron.MenuItemConstructorOptions | Electron.MenuItem>,
  );
  tray.setContextMenu(fallbackMenu);
  // info 兜底菜单同步应用为应用菜单，与原逻辑保持一致（完整菜单加载成功后覆盖）
  Menu.setApplicationMenu(fallbackMenu);

  // info 异步加载完整菜单（含动态数据），失败后延迟重试，不阻塞托盘可用
  void loadFullContextMenu(generation, mainWindow, isBasics);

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
  // info 递增代际，使托管重试任务失效
  trayGeneration += 1;
  if (trayRefreshTimer) {
    clearTimeout(trayRefreshTimer);
    trayRefreshTimer = null;
  }
  registerTraySpeedSink(null);
  if (trayThemeListener) {
    nativeTheme.removeListener('updated', trayThemeListener);
    trayThemeListener = null;
  }
  if (tray) {
    tray.destroy();
    tray = null;
  }
}

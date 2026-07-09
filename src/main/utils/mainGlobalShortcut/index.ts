import { BrowserWindow } from 'electron';
import { DesktopAppShortcutList } from '../nodeServer/store/desktopLnk/shortcut';
import { ShortcutSourceType } from '../nodeServer/types/desktopLnk/ShortcutSql';
import { ShortcutStartMap } from '../nodeServer/types/desktopLnk/ShortcutStartMap';
import {
  registerDesktopAppGlobalShortcut,
  RegisterWindowProps,
} from './wallpaperGlobalShortcut';
import { YuanPlatformShortcutMap } from './map';
import { openDesktopLnk } from '../desktopLnk';

export function registerCallback(id: number, status: number) {
  DesktopAppShortcutList.registerStatus(id, status);
}

export async function mainGlobalShortcut(mainWindow: BrowserWindow) {
  if (!mainWindow) {
    throw new Error('"mainWindow" is not defined');
  }

  const list = await DesktopAppShortcutList.queryAll({
    open: 1,
    global: 1,
  });

  list.map((item) => {
    const { name, shortcut, id } = item;

    const props = {
      shortcut,
      registerCallback,
      name,
      id,
      mainWindow,
    };

    registerAssignShortcut(name as ShortcutStartMap, props);
  });

  // info 联动自启动: 启动时自动打开配置了联动自启动的桌面应用
  await autoStartDesktopApps();
}

// info 联动自启动逻辑
async function autoStartDesktopApps() {
  // info 查询所有启用且开启联动自启动的快捷方式
  const autoStartList = await DesktopAppShortcutList.queryAll({
    open: 1,
  });

  const autoStartApps = autoStartList.filter(
    (item) =>
      item.autoStart === 1 &&
      // info 仅对外部桌面应用执行联动自启动,内置应用直接跳过
      item.type === ShortcutSourceType.System
  );

  autoStartApps.map((item) => {
    const count = item.autoStartCount ?? 1;
    for (let i = 0; i < count; i++) {
      try {
        openDesktopLnk(item.name);
      } catch {
        // info 单个应用启动失败不影响后续应用启动
      }
    }
  });
}

export function registerAssignShortcut(
  name: ShortcutStartMap | string,
  props: RegisterWindowProps
) {
  const yuanFunc =
    YuanPlatformShortcutMap[
      name as Exclude<ShortcutStartMap, ShortcutStartMap.YuanFullScreen>
    ];

  if (yuanFunc) {
    yuanFunc?.(props);
  } else {
    registerDesktopAppGlobalShortcut(props);
  }
}

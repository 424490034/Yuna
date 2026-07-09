import { combineReducers, createStore } from 'redux';

import wallReducer, { WallpaperState } from './wallpaper';
import taskReducer, { TaskbarState } from './taskbar';
import deskReducer, { DesktopDefState } from './desktop';
import menuReducer, { StartMenuState } from './startmenu';
import paneReducer, { SidepaneState } from './sidepane';
import widReducer, { WidpaneState } from './widpane';
import appReducer, { DefState } from './apps';
import menusReducer, { MenuDefState } from './menu';
import globalReducer, { GlobalDefState } from './globals';
import settReducer, { SettingState } from './settings';
import fileReducer, { FilesDefState } from './files';

const allReducers = combineReducers({
  wallpaper: wallReducer,
  taskbar: taskReducer,
  desktop: deskReducer,
  startmenu: menuReducer,
  sidepane: paneReducer,
  widpane: widReducer,
  apps: appReducer,
  menus: menusReducer,
  globals: globalReducer,
  setting: settReducer,
  files: fileReducer,
});

export type AllReducers = {
  wallpaper: WallpaperState;
  taskbar: TaskbarState;
  desktop: DesktopDefState;
  startmenu: StartMenuState;
  sidepane: SidepaneState;
  widpane: WidpaneState;
  apps: DefState;
  menus: MenuDefState;
  globals: GlobalDefState;
  setting: SettingState;
  files: FilesDefState;
  project: DefState;
};

const store = createStore(allReducers);

export default store;

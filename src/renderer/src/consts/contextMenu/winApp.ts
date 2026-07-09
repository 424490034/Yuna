import { MenuData, MenuDef } from '../../reducers/menu';

export const WinAppMenuDataConfig: MenuData = {
  width: '200px',
  secwid: '200px',
};

export enum WinAppMenuActionType {
  OpenWinApp = 'OPEN-WIN-APP',
  OpenWinAppExplorer = 'OPEN-WIN-APP-EXPLORER',
  CopyWinAppPath = 'COPY-WIN-APP-PATH',
}

export const WinAppMenus: MenuDef[] = [
  {
    name: '打开',
    action: WinAppMenuActionType.OpenWinApp,
    payload: 'open',
  },
  {
    type: 'hr',
  },
  {
    action: WinAppMenuActionType.OpenWinAppExplorer,
    name: '资源管理器打开',
    payload: 'openExplorer',
    icon: 'explorer',
  },
  {
    action: WinAppMenuActionType.CopyWinAppPath,
    name: '复制路径',
    payload: 'copyExplorer',
  },
];

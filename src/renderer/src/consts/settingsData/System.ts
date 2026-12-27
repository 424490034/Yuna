import { SettingMenuType } from '../../features/settings/consts/menuSystemType';
import { SettingsMenuKeys } from './SettingsMenuKeys';

export const System = [
  {
    type: SettingMenuType.SysTop,
  },
  {
    type: SettingMenuType.Tile,
    name: '应用设置',
    desc: '启动、关闭、托盘与任务栏行为',
    icon: '⚙',
    menuKey: SettingsMenuKeys.ApplicationSettings,
    childMenu: [
      {
        type: SettingMenuType.CustomComp,
        menuKey: SettingsMenuKeys.ApplicationSettings,
        childMenu: [],
      },
    ],
  },
];

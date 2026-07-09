import { SettingMenuType } from '../../features/settings/consts/menuSystemType';

export const WindowsUpdate = [
  {
    type: SettingMenuType.UpdateTop,
  },
  {
    type: SettingMenuType.SubHeading,
    name: '更多选项',
  },
  {
    type: SettingMenuType.Tile,
    name: '暂停更新',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '更新历史记录',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '高级选项',
    desc: '传递优化、可选更新、活跃时间以及其他更新设置',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '系统预览体验计划',
    desc: '获取系统的预览版本，以分享有关新功能和更新的反馈',
    icon: '',
  },
];

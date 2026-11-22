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
  {
    type: SettingMenuType.Tile,
    name: '屏幕',
    desc: '显示器、亮度、夜间模式、显示器配置文件',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '声音',
    desc: '音量、输出、输入、声音设备',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '通知',
    desc: '来自应用和系统的通知，请勿打扰',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '专注',
    desc: '减少干扰',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '电源和电池',
    desc: '睡眠、电池使用情况、节电模式',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '存储',
    desc: '存储空间、驱动器、配置规则',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '就近共享',
    desc: '可发现性、收到文件的位置',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '多任务处理',
    desc: '贴靠窗口、桌面、任务切换',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '激活',
    desc: '激活状态、订阅、产品密钥',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '疑难解答',
    desc: '建议的疑难解答．首选项和历史记录',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '恢复',
    desc: '重置、高级启动、返回',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '投影到此电脑',
    desc: '权限、配对PIN、可发现性',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '远程桌面',
    desc: '远程桌面用户，连接权限',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '剪贴板',
    desc: '剪切和复制历史记录.同步、清除',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '系统信息',
    desc: '设备规格，重命名电脑、 wWindows规格',
    icon: '',
  },
];

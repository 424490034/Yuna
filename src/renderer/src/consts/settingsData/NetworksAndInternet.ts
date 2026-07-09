import { SettingMenuType } from '../../features/settings/consts/menuSystemType';

export const NetworksAndInternet = [
  {
    type: SettingMenuType.NetTop,
  },
  {
    type: SettingMenuType.Tile,
    name: 'WiFi',
    desc: '连接,管理已知网络,按流量计费的网络',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: 'VPN',
    desc: '添加、连接、管理',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '移动热点',
    desc: '共享 Internet连接',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '飞行模式',
    desc: '停止无线通信',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '代理',
    desc: '用于Wi-Fi 和以太网连接的代理服务器',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '拨号',
    desc: '设置拨号Internet 连接',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '高级网络设置',
    desc: '查看所有网络适配器，网络重詈',
    icon: '',
  },
];

import { SettingMenuType } from '../../features/settings/consts/menuSystemType';

export const Accounts = [
  {
    type: SettingMenuType.AccountsTop,
  },
  {
    type: SettingMenuType.SubHeading,
    name: '账户设置',
  },
  {
    type: SettingMenuType.Tile,
    name: '你的系统授权账户',
    desc: '订阅，奖励和更多',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '你的信息',
    desc: '个人资料照片',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '登录选项',
    desc: 'Windows Hello、安全密钥、密码、动态锁',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '电子邮件和帐户',
    desc: '电子邮件、日历和联系人使用的帐户',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '家庭',
    desc: '管理家庭组、编辑帐户类型和设备权限',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '系统备份',
    desc: '备份文件、应用和首选项，以便跨设备将其还原',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '其他用户',
    desc: '设备访问权限、工作或学校用户、展台分配的访问权限',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '登录工作或学校帐户',
    desc: '电子邮件、应用和网络等组织资源',
    icon: '',
  },
];

import { SettingMenuType } from '../../features/settings/consts/menuSystemType';

export const TimeLanguage = [
  {
    type: SettingMenuType.TimeTop,
  },
  {
    type: SettingMenuType.Tile,
    name: '日期和时间',
    desc: '时区、自动时钟设置、日历显示',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '语言和区域',
    desc: 'windows显示语言、首选语言、区域格式',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '输入',
    desc: '觖摸键盘、文本建议、首选项',
    icon: '',
  },
  {
    type: SettingMenuType.Tile,
    name: '语音',
    desc: '语音语言．语音识别麦克风设置、声音',
    icon: '',
  },
  {
    type: SettingMenuType.LangSwitcher,
  },
];

import { openDesktopLnk } from '../../desktopLnk';
import { DesktopTrayLnk } from '../../nodeServer/store/desktopLnk/trayLnk';
import { LnkFiles } from '../../nodeServer/types/desktopLnk';
import { getSystemInfo } from './system';
import TinyPinyin from 'tiny-pinyin';

// 获取每个 name 的第一个字符并转换为拼音首字母
const getPinyinFirstChar = (char: string): string => {
  // 判断是否是中文字符
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x80]/.test(char)) {
    return TinyPinyin.convertToPinyin(char, '', true)[0].toUpperCase();
  } else {
    return char.toUpperCase(); // 非中文字符直接返回大写字母
  }
};

async function getLnkConfig() {
  const list = (await DesktopTrayLnk.queryAll()) || [];

  // 获取每个 name 的第一个字符并转换为拼音首字母
  const sortedData = list.sort((a, b) => {
    // 获取第一个字符
    const firstCharA = ((a as LnkFiles).name || '')[0];
    const firstCharB = ((b as LnkFiles).name || '')[0];

    const pinyinFirstCharA = getPinyinFirstChar(firstCharA);
    const pinyinFirstCharB = getPinyinFirstChar(firstCharB);

    // 按拼音首字母排序
    return pinyinFirstCharA.localeCompare(pinyinFirstCharB);
  });

  const lnkConfigList = sortedData.map((item) => ({
    label: item.name,
    click: () => {
      openDesktopLnk(item.lnkPath);
    },
  }));

  return {
    label: '桌面应用',
    submenu: lnkConfigList,
  };
}

export async function getDesktopLnkTray(): Promise<
  Electron.MenuItemConstructorOptions[]
> {
  const lnkConfig = await getLnkConfig();

  const systemConfig = await getSystemInfo();
  const list = [
    lnkConfig,
    systemConfig,
    {
      type: 'separator',
    },
  ];
  return list.filter((item) => !!item) as Electron.MenuItemConstructorOptions[];
}

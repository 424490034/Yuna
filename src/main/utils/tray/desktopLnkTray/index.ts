import { openDesktopLnk } from '../../desktopLnk';
import { DesktopTrayLnk } from '../../nodeServer/store/desktopLnk/trayLnk';
import { LnkFiles, ScanSourceId } from '../../nodeServer/types/desktopLnk';
import { getSystemInfo } from './system';
import TinyPinyin from 'tiny-pinyin';

// 桌面快捷方式来源标识（用户桌面 + 公共桌面），开始菜单来源不展示
const DESKTOP_SOURCES: ReadonlySet<ScanSourceId> = new Set([
  'userDesktop',
  'publicDesktop',
]);

// 判断 .lnk 是否位于桌面目录（旧缓存无 source 字段时的路径兜底）
const isDesktopPath = (lnkPath: string): boolean => {
  const normalized = lnkPath.replace(/\//g, '\\').replace(/\\+$/, '');
  const segments = normalized.split('\\');
  const parentSegment = segments[segments.length - 2] ?? '';
  return parentSegment.toLowerCase() === 'desktop';
};

// 判断是否为桌面快捷方式：source 为权威依据，旧缓存缺失时按路径兜底
const isDesktopLnk = (item: LnkFiles): boolean => {
  if (item.source) return DESKTOP_SOURCES.has(item.source);
  return isDesktopPath(item.lnkPath);
};

// 获取每个 name 的第一个字符并转换为拼音首字母，空值返回空串避免排序崩溃
const getPinyinFirstChar = (char: string): string => {
  // info 空名兜底，避免 undefined 调用字符串方法崩溃
  if (!char) return '';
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

  // 仅展示原桌面获取到的快捷方式（排除开始菜单应用），避免托盘菜单条目过多
  const desktopOnly = list.filter((item) => isDesktopLnk(item));

  // 获取每个 name 的第一个字符并转换为拼音首字母（空名兜底为空串）
  const sortedData = desktopOnly.sort((a, b) => {
    // 获取第一个字符（name 为空时取空串，避免 undefined 崩溃）
    const firstCharA = ((a as LnkFiles).name || '')[0] ?? '';
    const firstCharB = ((b as LnkFiles).name || '')[0] ?? '';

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

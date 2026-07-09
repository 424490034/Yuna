/* eslint-disable @typescript-eslint/no-explicit-any */
import { useSelector } from 'react-redux';
import Pinyin from 'tiny-pinyin';
import { useSystemInfoConfigContext } from '../providers/systemInfo';

const classifyApps = (apps: any[]) => {
  const allApps: any[] = Array.from({ length: 27 }, () => []); // 27组，第0组为"#"

  apps.forEach((app) => {
    const name = app.name.trim();
    const firstChar = name[0];
    let index;

    if (/[\u4e00-\u9fa5]/.test(firstChar)) {
      // 中文字符，获取拼音首字母
      const pinyinFirstChar = Pinyin.convertToPinyin(
        firstChar,
        '',
        true
      )[0].toUpperCase();
      index = pinyinFirstChar.charCodeAt(0) - 65 + 1; // A-Z 对应索引 1-26
    } else if (/[A-Za-z]/.test(firstChar)) {
      // 英文字母
      index = firstChar.toUpperCase().charCodeAt(0) - 65 + 1; // A-Z 对应索引 1-26
    } else {
      // 不识别的字符
      index = 0; // 放入 "#" 分类
    }

    if (index >= 1 && index <= 26) {
      allApps[index].push(app); // 分类到对应字母
    } else {
      allApps[0].push(app); // 分类到 "#"
    }
  });

  return allApps;
};

const formatLastUsed = (lastUsed: number): string => {
  if (lastUsed < 0) return 'Recently Added';
  if (lastUsed < 10) return 'Just Now';
  if (lastUsed < 60) return `${lastUsed}m ago`;
  if (lastUsed < 360) return `${Math.floor(lastUsed / 60)}h ago`;
  return '';
};

const useStartMenu = () => {
  const { desktopInfo } = useSystemInfoConfigContext();

  return useSelector((state: any) => {
    const systemApps = [
      ...(state?.allApps || []),
      ...(desktopInfo.lnkFiles && desktopInfo.lnkFiles.length
        ? desktopInfo.lnkFiles.map((item) => ({
            name: `${item.name}-系统应用`,
            icon: item.iconPath || 'home',
            type: 'systemApp',
            action: item.lnkPath,
          }))
        : []),
    ];
    const arr = {
      ...state.startmenu,
    };

    // 补齐 pnApps 至 6 的倍数
    const ln = (6 - (arr.pnApps.length % 6)) % 6;
    arr.pnApps = [
      ...arr.pnApps,
      ...Array.from({ length: ln }, () => ({ empty: true })),
    ];

    // 格式化 rcApps 的 lastUsed
    arr.rcApps = arr.rcApps.map((app: any) => ({
      ...app,
      lastUsed: formatLastUsed(app.lastUsed),
    }));

    // 提取并排序 apps
    const tmpApps = Object.keys(state.apps)
      .filter((key) => key !== 'hz')
      .map((key) => state.apps[key])
      .sort((a: any, b: any) => a.name.localeCompare(b.name));

    const appList = [...tmpApps, ...systemApps];
    // 分类 apps
    arr.contApps = classifyApps(appList);
    arr.allApps = appList;

    return arr;
  });
};

export default useStartMenu;

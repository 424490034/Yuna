import Pinyin from 'tiny-pinyin';
import { AllApps } from './afApps';

export const classifyByFirstLetter = (apps: AllApps[]) => {
  const allApps: AllApps[][] = [];
  const tmpApps: AllApps[] = Object.keys(apps)
    .filter((x) => x != 'hz')
    .map((key) => {
      return apps[key as keyof typeof apps];
    }) as AllApps[];

  // 排序（按拼音首字母）
  tmpApps.sort((a: AllApps, b: AllApps) => {
    const getFirstLetter = (str: string) => {
      const char = str.trim()[0];
      // 如果是中文，获取拼音首字母；否则直接返回字符大写形式
      if (/[\u4e00-\u9fa5]/.test(char)) {
        return Pinyin.convertToPinyin(char, '', true)[0].toUpperCase();
      }
      return char.toUpperCase();
    };

    const firstA = getFirstLetter(a.name);
    const firstB = getFirstLetter(b.name);

    return firstA > firstB ? 1 : firstB > firstA ? -1 : 0;
  });

  // 初始化分组数组
  for (let i = 0; i < 27; i++) {
    allApps[i] = [] as unknown as AllApps[];
  }

  // 按首字母分组
  for (let i = 0; i < tmpApps.length; i++) {
    const name = tmpApps[i].name.trim();
    const firstChar = name[0];

    // 获取首字母
    let t1;
    if (/[\u4e00-\u9fa5]/.test(firstChar)) {
      // 如果是中文字符，获取拼音首字母
      t1 = Pinyin.convertToPinyin(firstChar, '', true)[0]
        .toUpperCase()
        .charCodeAt(0);
    } else {
      // 否则直接获取字符的大写形式
      t1 = firstChar.toUpperCase().charCodeAt(0);
    }

    if (t1 > 64 && t1 < 91) {
      // 如果是字母 A-Z，存入对应的分组
      allApps[t1 - 64].push(tmpApps[i]);
    } else {
      // 非字母存入第 0 组
      allApps[0].push(tmpApps[i]);
    }
  }

  return { allApps, tmpApps };
};

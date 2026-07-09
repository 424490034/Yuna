import { isExistFolder, readFileStr } from '../node/utils';

/**
 * @file 解析项目下的package文件
 */
export async function parsePackage(filePath: string) {
  const packagePath = `${filePath}\\package.json`;

  const isHave = await isExistFolder(packagePath);
  if (isHave) {
    const packageStr = await readFileStr(packagePath);

    return {
      isError: false,
      data: JSON.parse(packageStr),
    };
  }

  return {
    isError: true,
    data: {},
  };
}

export function strSlice(str: string) {
  const keyName = '"scripts"';
  const num = str.indexOf(keyName) + keyName.length;
  const str2 = str.slice(num, str.length);
  if (str2.indexOf(':') === -1) {
    return {};
  }
  const num2 = str2.indexOf(':') + 1;
  const str3 = str2.slice(num2, str2.length);
  if (str3.indexOf('},') === -1) {
    return {};
  }
  const num3 = str2.indexOf('},');
  const str4 = str3.slice(0, num3);
  return str4;
}

/**
 * @function 提供给node使用 返回读取字符串
 */
export async function parsePackageStr(filePath: string) {
  const packagePath = `${filePath}\\package.json`;

  const isHave = await isExistFolder(packagePath, undefined);

  if (isHave) {
    const packageStr = await readFileStr(packagePath);

    const dataStr = strSlice(packageStr);

    return {
      isError: false,
      data: dataStr,
    };
  }

  return {
    isError: true,
    data: {},
  };
}

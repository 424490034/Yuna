import path from 'path';
import { getNative } from '../desktopWindow';

// info 原生模块类型
type IconNativeModule = {
  icon_getPng?: (
    filePath: string,
    destinationPath: string,
    iconIndex: number,
    size: number,
  ) => boolean;
};

// info 获取图标原生模块(含存在性校验)
function getIconNative(): IconNativeModule | null {
  try {
    const m = getNative() as unknown as IconNativeModule;
    if (m && typeof m.icon_getPng === 'function') {
      return m as unknown as NonNullable<IconNativeModule>;
    }
  } catch {
    void 0;
  }
  return null;
}

// info 提取文件图标为 PNG
export function extractIconPng(
  filePath: string,
  destinationPath: string,
  iconIndex: number = 0,
  size: number = 256,
): boolean {
  const native = getIconNative();
  if (!native) {
    return false;
  }
  try {
    return native.icon_getPng!(filePath, destinationPath, iconIndex, size);
  } catch {
    return false;
  }
}

// info 批量提取文件图标为 PNG
export function extractIconsPng(
  filePaths: string | string[],
  destinationPath: string,
  options?: {
    format?: string;
    outputBaseName?: string;
    iconIndex?: number;
    size?: number;
  },
): boolean {
  const native = getIconNative();
  if (!native) {
    return false;
  }
  try {
    const files = Array.isArray(filePaths) ? filePaths : [filePaths];
    const format = options?.format ?? 'png';
    for (const element of files) {
      const base =
        options?.outputBaseName ||
        path.basename(element, path.extname(element));
      const finalDestinationPath = path.join(
        destinationPath,
        `${base}.${format}`,
      );
      native.icon_getPng!(
        element,
        finalDestinationPath,
        options?.iconIndex ?? 0,
        options?.size ?? 256,
      );
    }
    return true;
  } catch {
    return false;
  }
}

import { getNative } from '../../../../desktopWindow';
import type { WindowsVersionInfo } from '../../../../../types/native';

// info 查询 Windows 版本信息响应类型
export type WallpaperWindowsVersionQueryResponse = WindowsVersionInfo;

// info 查询 Windows 版本信息
export default async function (): Promise<WallpaperWindowsVersionQueryResponse> {
  const web = getNative();
  if (typeof web.getWindowsVersion === 'function') {
    return web.getWindowsVersion();
  }
  // info 降级：无法获取版本信息时默认为 Win10
  return {
    major: 10,
    minor: 0,
    build: 19045,
    isWindows10OrLower: true,
    isRaisedDesktop: false,
  };
}

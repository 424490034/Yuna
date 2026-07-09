import { WallpaperAttachConfigStore } from '../../../store/desktopWallpaper/wallpaperAttachConfig';
import { WallpaperAttachConfigType } from '../../../types/desktopWallpaper/wallpaperAttachConfig';

// info 查询壁纸窗口附加配置响应类型
export type WallpaperAttachConfigQueryResponse = WallpaperAttachConfigType;

// info 查询壁纸窗口附加配置
export default async function (): Promise<WallpaperAttachConfigQueryResponse> {
  return WallpaperAttachConfigStore.query();
}

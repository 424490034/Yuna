import { LogicFuncProps } from '../../../publicRouter';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';

// info 获取壁纸详情请求类型
export type DesktopWallpaperPublicDetailRequest = {
  // info 壁纸ID
  id: number;
};

type DesktopWallpaperPublicDetailProps = LogicFuncProps<
  DesktopWallpaperModel,
  DesktopWallpaperPublicDetailRequest
>;

// info 获取壁纸详情公共服务
export default async function (
  requestData: DesktopWallpaperPublicDetailProps,
): Promise<DesktopWallpaperModel> {
  const {
    requestBody: { body },
  } = requestData;

  const { id } = body;

  return (await DesktopWallpaper.detail(id)) as DesktopWallpaperModel;
}

import { DesktopWallpaper } from '../../store/desktopWallpaper';
import { DesktopVideoPlayControl } from '../../store/desktopWallpaper/desktopVideoPlayControl';
import { DesktopVideoPlayList } from '../../store/desktopWallpaper/desktopVideoPlayList';
import { DesktopWallpaperModel } from '../../types/desktopWallpaper';
import { LogicFuncProps } from '../../router';

export type WallpaperQueryRequest = {
  // info 指定壁纸ID
  id?: number;
  // info 当前页
  page?: number;
  // info 每页数量
  pageSize?: number;
};

export type WallpaperQueryResponse = {
  data: DesktopWallpaperModel[];
};

type WallpaperQueryProps = LogicFuncProps<
  WallpaperQueryResponse,
  WallpaperQueryRequest
>;

// info 查询
export default async (
  requestData: WallpaperQueryProps,
): Promise<WallpaperQueryResponse> => {
  const {
    requestBody: { body = {} },
  } = requestData;
  // info 检查目前控制器所配置歌单
  const control = await DesktopVideoPlayControl.query();

  if (
    control.wallpaperPlayerListPattern === undefined ||
    control.wallpaperPlayerListPattern === 'initPlayer'
  ) {
    if (typeof body.id === 'number') {
      const detail = await DesktopWallpaper.detail(body.id);

      return {
        data: detail ? [detail] : [],
      };
    }

    if (body.page && body.pageSize) {
      const result = await DesktopWallpaper.queryWallpaper({
        page: body.page,
        pageSize: body.pageSize,
      });

      return {
        data: result.list,
      };
    }

    const data = await DesktopWallpaper.queryAll();

    return {
      data,
    };
  }

  const data = await DesktopVideoPlayList.detail(
    control.wallpaperPlayerListPattern,
  );
  const wallpapers = (data?.wallpapers ?? []) as DesktopWallpaperModel[];
  const filteredWallpapers =
    typeof body.id === 'number'
      ? wallpapers.filter((wallpaper) => wallpaper.id === body.id)
      : wallpapers;

  if (body.page && body.pageSize) {
    const start = (body.page - 1) * body.pageSize;

    return {
      data: filteredWallpapers.slice(start, start + body.pageSize),
    };
  }

  return {
    data: filteredWallpapers,
  };
};

import { KnexQueryReturn } from '../../../../sqlite3/knex';
import { LogicFuncProps } from '../../../publicRouter';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopWallpaperModel } from '../../../types/desktopWallpaper';
import { PageTypeProps } from '../../../types';

// info 查询壁纸列表请求类型
export type DesktopWallpaperPublicQueryRequest = Partial<PageTypeProps> & {
  // info 壁纸名称模糊搜索
  name?: string;
  // info 壁纸类型筛选
  type?: string;
  // info 壁纸媒体类型筛选 video/image
  wallpaperType?: string;
  // info 壁纸标签筛选
  tags?: string;
};

// info 查询壁纸列表响应类型
export type DesktopWallpaperPublicQueryResponse =
  KnexQueryReturn<DesktopWallpaperModel>;

type DesktopWallpaperPublicQueryProps = LogicFuncProps<
  DesktopWallpaperPublicQueryResponse,
  DesktopWallpaperPublicQueryRequest
>;

// info 查询壁纸列表公共服务
export default async function (
  requestData: DesktopWallpaperPublicQueryProps,
): Promise<DesktopWallpaperPublicQueryResponse> {
  const {
    requestBody: { body },
  } = requestData;

  // info 调用内部查询接口
  const result = await DesktopWallpaper.queryWallpaper({
    name: body.name,
    type: body.type,
    page: body.page,
    pageSize: body.pageSize,
  });

  return result;
}

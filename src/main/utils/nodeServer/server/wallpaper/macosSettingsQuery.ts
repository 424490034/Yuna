import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import {
  MacOSWallpaperSettingsQueryRequest,
  MacOSWallpaperSettingsModel,
} from '../../types/wallpaper/macosSettings';

// info macOS壁纸设置查询请求参数类型
type MacOSWallpaperSettingsQueryProps = LogicFuncProps<
  MacOSWallpaperSettingsModel,
  MacOSWallpaperSettingsQueryRequest
>;

// info 查询macOS壁纸设置 不存在则创建默认配置
export default async (requestData: MacOSWallpaperSettingsQueryProps) => {
  const {
    requestBody: { body },
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 根据显示器ID查询或创建默认配置
  const data = await MacOSWallpaperStore.queryOrCreate(body.wallpaperId);

  return {
    data,
  };
};

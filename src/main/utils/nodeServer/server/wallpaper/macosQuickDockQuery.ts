import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import {
  MacOSQuickDockQueryRequest,
  MacOSQuickDockModel,
} from '../../types/wallpaper/macosSettings';

// info macOS快捷方式查询请求参数类型
type MacOSQuickDockQueryProps = LogicFuncProps<
  MacOSQuickDockModel[],
  MacOSQuickDockQueryRequest
>;

// info 查询macOS快捷方式列表
export default async (requestData: MacOSQuickDockQueryProps) => {
  const {
    requestBody: { body },
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 根据显示器ID和同步模式查询快捷方式列表
  const data = await MacOSWallpaperStore.queryQuickDock(
    body.wallpaperId,
    body.syncEnabled,
  );

  return {
    data,
  };
};

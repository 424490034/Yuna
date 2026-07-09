import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import {
  MacOSWallpaperSettingsUpdateRequest,
  MacOSWallpaperSettingsModel,
} from '../../types/wallpaper/macosSettings';

// info macOS壁纸设置更新请求参数类型
type MacOSWallpaperSettingsUpdateProps = LogicFuncProps<
  MacOSWallpaperSettingsModel,
  MacOSWallpaperSettingsUpdateRequest
>;

// info 更新macOS壁纸设置
export default async (requestData: MacOSWallpaperSettingsUpdateProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 调用Store更新设置
  const data = await MacOSWallpaperStore.updateSettings(
    body.wallpaperId,
    body.data,
  );

  // info 通知所有窗口设置已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSSettingsChanged);

  return {
    data,
  };
};

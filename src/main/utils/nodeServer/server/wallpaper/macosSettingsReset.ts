import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import {
  MacOSWallpaperSettingsResetRequest,
  MacOSWallpaperSettingsModel,
} from '../../types/wallpaper/macosSettings';

// info macOS壁纸设置重置请求参数类型
type MacOSWallpaperSettingsResetProps = LogicFuncProps<
  MacOSWallpaperSettingsModel,
  MacOSWallpaperSettingsResetRequest
>;

// info 重置macOS壁纸设置
export default async (requestData: MacOSWallpaperSettingsResetProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 调用Store重置设置
  const data = await MacOSWallpaperStore.resetSettings(body.wallpaperId);

  // info 通知所有窗口设置已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSSettingsChanged);

  return {
    data,
  };
};

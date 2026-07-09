import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import { MacOSWallpaperSettingsModel } from '../../types/wallpaper/macosSettings';

// info macOS壁纸设置同步切换请求参数类型
type MacOSWallpaperSettingsSyncToggleRequest = {
  wallpaperId: string;
  // info 是否启用同步
  syncEnabled: boolean;
};

type MacOSWallpaperSettingsSyncToggleProps = LogicFuncProps<
  MacOSWallpaperSettingsModel,
  MacOSWallpaperSettingsSyncToggleRequest
>;

// info 切换macOS壁纸设置同步开关
export default async (requestData: MacOSWallpaperSettingsSyncToggleProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 批量更新所有窗口的快捷应用同步开关状态
  await MacOSWallpaperStore.updateSyncForAllWallpapers(body.syncEnabled);

  // info 查询当前窗口的最新配置返回
  const data = await MacOSWallpaperStore.queryOrCreate(body.wallpaperId);

  // info 通知所有窗口设置已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSSettingsChanged);
  // info 通知所有窗口快捷方式已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSQuickDockChanged);

  return {
    data,
  };
};

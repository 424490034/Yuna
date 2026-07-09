import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import {
  MacOSQuickDockRemoveRequest,
  MacOSQuickDockModel,
} from '../../types/wallpaper/macosSettings';

// info macOS快捷方式移除请求参数类型
type MacOSQuickDockRemoveProps = LogicFuncProps<
  MacOSQuickDockModel[],
  MacOSQuickDockRemoveRequest
>;

// info 移除macOS快捷方式
export default async (requestData: MacOSQuickDockRemoveProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 调用Store移除快捷方式
  const data = await MacOSWallpaperStore.removeQuickDock(
    body.wallpaperId,
    body.lnkPath,
    body.syncEnabled,
  );

  // info 通知所有窗口快捷方式已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSQuickDockChanged);

  return {
    data,
  };
};

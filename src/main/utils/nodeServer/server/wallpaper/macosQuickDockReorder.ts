import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import {
  MacOSQuickDockReorderRequest,
  MacOSQuickDockModel,
} from '../../types/wallpaper/macosSettings';

// info macOS快捷方式排序请求参数类型
type MacOSQuickDockReorderProps = LogicFuncProps<
  MacOSQuickDockModel[],
  MacOSQuickDockReorderRequest
>;

// info 重新排序macOS快捷方式
export default async (requestData: MacOSQuickDockReorderProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 调用Store重新排序快捷方式
  const data = await MacOSWallpaperStore.reorderQuickDock(
    body.wallpaperId,
    body.items,
    body.syncEnabled,
  );

  // info 通知所有窗口快捷方式已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSQuickDockChanged);

  return {
    data,
  };
};

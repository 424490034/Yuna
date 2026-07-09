import { IpcMainKey } from '../../../../consts';
import { LogicFuncProps } from '../../router';
import { MacOSWallpaperStore } from '../../store/wallpaper/macosSettings';
import { broadcastToAllWindows } from '../../utils/ipcBroadcast';
import {
  MacOSQuickDockAddRequest,
  MacOSQuickDockModel,
} from '../../types/wallpaper/macosSettings';

// info macOS快捷方式添加请求参数类型
type MacOSQuickDockAddProps = LogicFuncProps<
  MacOSQuickDockModel[],
  MacOSQuickDockAddRequest
>;

// info 添加macOS快捷方式
export default async (requestData: MacOSQuickDockAddProps) => {
  const {
    requestBody: { body },
    mainWindow,
  } = requestData;

  // info wallpaperId非空验证 空字符串为保留值
  if (!body.wallpaperId) {
    return { data: null, message: 'wallpaperId is required' };
  }

  // info 调用Store添加快捷方式
  const data = await MacOSWallpaperStore.addQuickDock(
    body.wallpaperId,
    body.lnkPath,
    body.name,
    body.iconPath,
    body.syncEnabled,
  );

  // info 通知所有窗口快捷方式已变更
  broadcastToAllWindows(mainWindow, IpcMainKey.MacOSQuickDockChanged);

  return {
    data,
  };
};

// src/main/utils/nodeServer/utils/binaryChangeBroadcast.ts
// info BinaryManager 工具变更事件 → IPC 广播（主进程 → 渲染层刷新版本状态）
import { IpcMainKey } from '../../../consts';
import { BinaryManager } from '../../binary/BinaryManager';
import { broadcastToAllWindows } from './ipcBroadcast';

// info 注册 BinaryManager 变更广播：安装/升级/卸载成功后推送给所有窗口
// info 返回取消订阅函数（openServe 关闭时调用，避免重复订阅泄漏）
export function registerBinaryChangeBroadcast(): () => void {
  return BinaryManager.onChange((event) => {
    broadcastToAllWindows(null, IpcMainKey.BinaryToolChanged, event);
  });
}

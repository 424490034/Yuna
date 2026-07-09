import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteConnectionConfig } from '../../types';

/** 重置连接码响应 */
export type RegenerateDLNARemoteConnectionCodeResponse = DLNARemoteConnectionConfig;

/** 随机生成 DLNA 手机遥控器连接码 */
export default async function (): Promise<RegenerateDLNARemoteConnectionCodeResponse> {
  return DLNARemoteConnectionCodeStore.regenerate();
}

import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteConnectionConfig } from '../../types';

/** 查询 DLNA 手机遥控器连接码响应 */
export type QueryDLNARemoteConnectionCodeResponse = DLNARemoteConnectionConfig;

/** 查询 DLNA 手机遥控器连接码 */
export default async function (): Promise<QueryDLNARemoteConnectionCodeResponse> {
  return DLNARemoteConnectionCodeStore.query();
}

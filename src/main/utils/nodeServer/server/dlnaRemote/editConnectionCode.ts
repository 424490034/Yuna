import { LogicFuncProps } from '../../router';
import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteConnectionConfig } from '../../types';

/** 编辑连接码请求 */
export type EditDLNARemoteConnectionCodeRequest = {
  connectionCode: string;
};

/** 编辑连接码响应 */
export type EditDLNARemoteConnectionCodeResponse = DLNARemoteConnectionConfig;

type EditDLNARemoteConnectionCodeProps = LogicFuncProps<
  EditDLNARemoteConnectionCodeRequest,
  EditDLNARemoteConnectionCodeResponse
>;

/** 编辑 DLNA 手机遥控器连接码 */
export default async function ({
  requestBody: { body },
}: EditDLNARemoteConnectionCodeProps): Promise<EditDLNARemoteConnectionCodeResponse> {
  return DLNARemoteConnectionCodeStore.update(body?.connectionCode ?? '');
}

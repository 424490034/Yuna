import { LogicFuncProps } from '../../router';
import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { DLNARemoteConnectionConfig } from '../../types';

/** 编辑远程配置请求参数 */
export type EditDLNARemoteConfigRequest = {
  allowSystemOpen: boolean;
};

/** 编辑远程配置响应 */
export type EditDLNARemoteConfigResponse = DLNARemoteConnectionConfig;

/** 编辑远程配置逻辑类型 */
type EditDLNARemoteConfigProps = LogicFuncProps<EditDLNARemoteConfigRequest, EditDLNARemoteConfigResponse>;

/** 编辑 DLNA 手机遥控器远程配置 */
export default async function ({
  requestBody: { body },
}: EditDLNARemoteConfigProps): Promise<EditDLNARemoteConfigResponse> {
  return DLNARemoteConnectionCodeStore.updateConfig({
    allowSystemOpen: body.allowSystemOpen,
  });
}

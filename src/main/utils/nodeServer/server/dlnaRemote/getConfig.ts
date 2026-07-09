import { LogicFuncProps } from '../../router';
import { DLNARemoteConnectionCodeStore } from '../../store/dlnaRemote/connectionCode';
import { requireDLNARemoteAccessToken } from './sessionManager';

/** 获取远程配置请求参数 */
export type GetDLNARemoteConfigRequest = {
  accessToken: string;
};

/** 获取远程配置响应 */
export type GetDLNARemoteConfigResponse = {
  allowSystemOpen: boolean;
};

/** 获取远程配置逻辑类型 */
type GetDLNARemoteConfigProps = LogicFuncProps<GetDLNARemoteConfigRequest, GetDLNARemoteConfigResponse>;

/** 查询 DLNA 手机遥控器远程配置 */
export const queryDLNARemoteConfig = (): GetDLNARemoteConfigResponse => {
  const config = DLNARemoteConnectionCodeStore.query();

  return {
    allowSystemOpen: config.allowSystemOpen ?? false,
  };
};

/** 获取 DLNA 手机遥控器远程配置 */
export default async function ({ requestBody: { body } }: GetDLNARemoteConfigProps): Promise<GetDLNARemoteConfigResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  return queryDLNARemoteConfig();
}

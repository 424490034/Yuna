import { updateRemoteTerminalAccessConfig } from '../../../remoteTerminal/accessConfig';
import { LogicFuncProps } from '../../router';

/** 更新外部终端访问配置请求体 */
export type UpdateRemoteTerminalAccessBody = {
  enabled?: boolean;
  ipWhitelist?: string[];
};

type UpdateConfigProps = LogicFuncProps<
  UpdateRemoteTerminalAccessBody,
  { enabled: boolean; ipWhitelist: string[] }
>;

/** 更新外部终端访问配置 */
export default async function (props: UpdateConfigProps): Promise<{ enabled: boolean; ipWhitelist: string[] }> {
  const body = props.requestBody?.body ?? {};
  const config = updateRemoteTerminalAccessConfig({
    enabled: body.enabled,
    ipWhitelist: body.ipWhitelist,
  });
  return { enabled: config.enabled, ipWhitelist: config.ipWhitelist };
}

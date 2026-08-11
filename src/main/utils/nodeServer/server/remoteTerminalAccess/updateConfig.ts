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
  // 仅携带显式提供的字段，避免 undefined 覆盖导致白名单被清空
  const patch: UpdateRemoteTerminalAccessBody = {};
  if (body.enabled !== undefined) {
    patch.enabled = body.enabled;
  }
  if (body.ipWhitelist !== undefined) {
    patch.ipWhitelist = body.ipWhitelist;
  }
  const config = updateRemoteTerminalAccessConfig(patch);
  return { enabled: config.enabled, ipWhitelist: config.ipWhitelist };
}

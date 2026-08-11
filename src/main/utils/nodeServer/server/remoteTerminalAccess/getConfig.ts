import { getRemoteTerminalAccessConfig } from '../../../remoteTerminal/accessConfig';
import { LogicFuncProps } from '../../router';

type GetConfigProps = LogicFuncProps<unknown, { enabled: boolean; ipWhitelist: string[] }>;

/** 查询外部终端访问配置（返回非敏感字段） */
export default async function (_props: GetConfigProps): Promise<{ enabled: boolean; ipWhitelist: string[] }> {
  const config = getRemoteTerminalAccessConfig();
  // 仅返回开关与白名单，不返回 authVersion 等敏感信息
  return { enabled: config.enabled, ipWhitelist: config.ipWhitelist };
}

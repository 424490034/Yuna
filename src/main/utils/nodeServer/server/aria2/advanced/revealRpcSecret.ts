import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { hasRpcSecret } from '../../../../aria2/advanced/rpcSecret';

/** 查看 RPC 密钥响应 */
export interface RevealRpcSecretResponse {
  /** RPC 密钥明文 */
  secret: string;
}

type RevealRpcSecretProps = LogicFuncProps<
  Record<string, never>,
  RevealRpcSecretResponse
>;

/**
 * 查看 RPC 密钥
 * 仅在用户主动触发时返回明文，不写入日志
 */
export default async function revealRpcSecret(
  _props: RevealRpcSecretProps,
): Promise<RevealRpcSecretResponse> {
  const configManager = Aria2Application.configManager;
  if (!configManager) {
    throw new Error('Aria2配置管理器未初始化');
  }
  const secret = configManager.getSystemConfig('rpc-secret');
  if (!hasRpcSecret(secret)) {
    throw new Error('RPC 密钥尚未配置');
  }
  aria2Logger.info('[Aria2-Server] 用户查看 RPC 密钥');
  return { secret: String(secret) };
}

import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { maskRpcSecret } from '../../../../aria2/advanced/rpcSecret';

/** 重置 RPC 密钥响应 */
export interface ResetRpcSecretResponse {
  /** 是否已重新配置 */
  configured: boolean;
  /** 新密钥掩码 */
  masked: string;
  /** 是否需要引擎重启 */
  restartRequired: boolean;
}

type ResetRpcSecretProps = LogicFuncProps<
  Record<string, never>,
  ResetRpcSecretResponse
>;

/**
 * 重置 RPC 密钥
 * 生成新密钥并持久化，运行中的引擎立即重启以应用新密钥
 */
export default async function resetRpcSecret(
  _props: ResetRpcSecretProps,
): Promise<ResetRpcSecretResponse> {
  const configManager = Aria2Application.configManager;
  if (!configManager) {
    throw new Error('Aria2配置管理器未初始化');
  }

  const secret = configManager.regenerateRpcSecret();
  aria2Logger.info('[Aria2-Server] 已重新生成 RPC 密钥');

  const running = Aria2Application.isRunning();
  if (running) {
    await Aria2Application.restartEngine();
  }

  return {
    configured: true,
    masked: maskRpcSecret(secret),
    restartRequired: !running,
  };
}

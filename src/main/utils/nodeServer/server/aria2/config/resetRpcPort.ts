import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { ENGINE_RPC_PORT } from '../../../../aria2/shared/constants';
import { aria2Logger } from '../../../../logger';

/** 恢复默认 RPC 端口响应 */
export interface ResetRpcPortResponse {
  /** 恢复后的 RPC 端口 */
  port: number;
  /** 是否已重启引擎立即生效 */
  restarted: boolean;
}

type ResetRpcPortProps = LogicFuncProps<
  Record<string, never>,
  ResetRpcPortResponse
>;

/**
 * 恢复默认 RPC 端口
 * 写入默认端口配置，引擎运行中则立即重启生效
 * @returns 端口与重启状态
 */
export default async function resetRpcPort(
  _props: ResetRpcPortProps,
): Promise<ResetRpcPortResponse> {
  const configManager = Aria2Application.configManager;
  if (!configManager) {
    throw new Error('Aria2 配置管理器未初始化');
  }

  // 恢复默认监听端口
  configManager.setUserConfig({ 'rpc-listen-port': ENGINE_RPC_PORT });

  // 引擎运行中则重启立即生效
  const restarted = Aria2Application.isRunning();
  if (restarted) {
    await Aria2Application.restartEngine();
  }

  aria2Logger.info('[Aria2-Server] 恢复默认 RPC 端口', {
    port: ENGINE_RPC_PORT,
    restarted,
  });

  return { port: ENGINE_RPC_PORT, restarted };
}

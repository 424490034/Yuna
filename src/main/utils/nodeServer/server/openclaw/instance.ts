/**
 * OpenClaw Gateway Manager Singleton
 * Provides a shared GatewayManager instance for all handlers
 */
import { GatewayManager } from '../../../openclaw/gateway/manager';
import { GatewayClient } from '../../../openclaw/gateway/client';
import { ClawHubService } from '../../../openclaw/gateway/clawhub';

let managerInstance: GatewayManager | null = null;
let clientInstance: GatewayClient | null = null;
let clawHubInstance: ClawHubService | null = null;

/** 获取全局 GatewayManager 单例 */
export function getGatewayManager(): GatewayManager {
  if (!managerInstance) {
    managerInstance = new GatewayManager();
  }
  return managerInstance;
}

/** 获取全局 GatewayClient 单例（保留兼容，新代码请使用 safeRpc） */
export function getGatewayClient(): GatewayClient {
  if (!clientInstance) {
    clientInstance = new GatewayClient(getGatewayManager());
  }
  return clientInstance;
}

/** 获取全局 ClawHubService 单例 */
export function getClawHubService(): ClawHubService {
  if (!clawHubInstance) {
    clawHubInstance = new ClawHubService();
  }
  return clawHubInstance;
}

/** 安全执行 Gateway RPC 调用，统一错误处理格式 */
export async function safeRpc<T>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
  const manager = getGatewayManager();
  if (!manager.isConnected()) {
    throw new Error('Gateway 未连接');
  }
  return manager.rpc<T>(method, params, timeoutMs);
}

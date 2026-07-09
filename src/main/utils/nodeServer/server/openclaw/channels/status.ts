import { getGatewayManager } from '../instance';

/**
 * 获取通道状态信息
 * 检查 Gateway 连接状态，未连接时返回空通道列表
 */
export default async function () {
  const manager = getGatewayManager();

  // Gateway 未连接时返回空通道列表
  if (!manager.isConnected()) {
    return { channels: [] };
  }

  return manager.rpc('channels.status', undefined, 8000);
}


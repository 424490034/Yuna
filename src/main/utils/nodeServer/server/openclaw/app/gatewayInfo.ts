import { getGatewayManager } from '../instance';

/** 获取 Gateway 连接信息 */
export default async function () {
  const manager = getGatewayManager();
  const status = manager.getStatus();
  const identity = manager.getDeviceIdentity();

  return {
    url: status.state === 'running' ? `http://127.0.0.1:${status.port}` : null,
    token: identity?.deviceId || null,
    port: status.port,
    state: status.state,
  };
}

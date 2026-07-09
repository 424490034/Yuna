import { getGatewayManager } from '../instance';
import { OpenClawControlModel } from '../../../store/ai/openclawControl';

export default async function () {
  const manager = getGatewayManager();
  const status = manager.getStatus();
  const token = await OpenClawControlModel.getSetting('gatewayToken');

  return {
    wsUrl:
      status.state === 'running' ? `ws://127.0.0.1:${status.port}/ws` : null,
    token: token || '',
    port: status.port,
    status,
    snapshot: manager.getCapabilitySnapshot(),
  };
}

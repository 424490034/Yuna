import { getGatewayManager } from '../instance';

export default async function () {
  const manager = getGatewayManager();
  const status = manager.getStatus();

  if (!manager.isConnected()) {
    return {
      ok: false,
      error: 'Gateway not connected',
      snapshot: manager.getCapabilitySnapshot(),
    };
  }

  const health = await manager.rpc('health');
  return {
    ...(typeof health === 'object' && health !== null ? health : { ok: true }),
    snapshot: manager.getCapabilitySnapshot(),
    status,
  };
}

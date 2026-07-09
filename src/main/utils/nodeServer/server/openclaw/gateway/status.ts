import { getGatewayManager } from '../instance';

export default async function () {
  const manager = getGatewayManager();
  return {
    ...manager.getStatus(),
    snapshot: manager.getCapabilitySnapshot(),
  };
}

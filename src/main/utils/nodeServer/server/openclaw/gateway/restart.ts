import { getGatewayManager } from '../instance';

export default async function () {
  const manager = getGatewayManager();
  await manager.restart();
  return { success: true };
}

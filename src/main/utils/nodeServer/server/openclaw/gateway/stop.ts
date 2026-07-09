import { getGatewayManager } from '../instance';

/** 停止 Gateway */
async function stopGateway() {
  const manager = getGatewayManager();
  await manager.stop();
  return { success: true };
}

export default stopGateway;

import { getGatewayManager } from '../instance';

export default async function () {
  const manager = getGatewayManager();

  try {
    const files = await manager.rpc<string[]>('logs.listLogFiles');
    return { files };
  } catch (error) {
    return { files: [] };
  }
}

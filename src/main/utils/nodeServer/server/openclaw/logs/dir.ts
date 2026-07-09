import { getGatewayManager } from '../instance';

export default async function () {
  const manager = getGatewayManager();

  try {
    const dir = await manager.rpc<string>('logs.getLogDir');
    return { dir };
  } catch (error) {
    return { dir: null };
  }
}

import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 断开渠道（通过 Gateway channels.logout 断开，将 channelId 映射为 channel） */
async function disconnectChannel({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return { success: false, error: 'Gateway 未连接' };
  try {
    const { channelId } = requestBody.body;
    const result = await manager.rpc('channels.logout', { channel: channelId });
    return result;
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

export default disconnectChannel;

import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 获取渠道详情（通过 channels.status 筛选） */
async function getChannelDetail({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  const { channelId } = (requestBody.body || requestBody.query || {}) as Record<string, unknown>;
  if (!manager.isConnected()) return null;
  try {
    const result = await manager.rpc('channels.status', undefined, 8000);
    const channels = (result as Record<string, unknown>)?.channels || result;
    if (Array.isArray(channels)) {
      return channels.find((ch: Record<string, unknown>) => ch.id === channelId || ch.channelId === channelId) || null;
    }
    return result;
  } catch {
    return null;
  }
}

export default getChannelDetail;

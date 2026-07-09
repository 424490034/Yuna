import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 获取会话历史消息（通过 sessions.preview 获取最新消息） */
async function getSessionHistory({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return [];
  try {
    const result = await manager.rpc('sessions.preview', requestBody.body, 8000);
    return result;
  } catch {
    return [];
  }
}

export default getSessionHistory;

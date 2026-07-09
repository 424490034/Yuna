import { getGatewayManager } from '../instance';
import type { LogicFuncProps } from '../../../router';

/** 获取会话详情（通过 sessions.list 获取列表后按 key 过滤） */
async function getSessionDetail({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { sessionKey } = (requestBody.body || {}) as Record<string, unknown>;
  const manager = getGatewayManager();
  if (!manager.isConnected()) return null;
  try {
    const result = await manager.rpc('sessions.list', requestBody.body, 8000);
    if (Array.isArray(result)) {
      return result.find(
        (s: Record<string, unknown>) => s.key === sessionKey || s.sessionKey === sessionKey,
      ) || null;
    }
    return result;
  } catch {
    return null;
  }
}

export default getSessionDetail;

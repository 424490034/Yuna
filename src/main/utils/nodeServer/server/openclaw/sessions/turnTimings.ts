import type { LogicFuncProps } from '../../../router';
import { getGatewayManager } from '../instance';

/** 计算轮次耗时 */
function calculateTurnTimings(
  messages: Array<{ role: string; content?: string; createdAt?: string; timestamp?: number }>,
): Array<{ userOccurrenceFromTail: number; durationMs: number }> {
  const timings: Array<{ userOccurrenceFromTail: number; durationMs: number }> = [];
  let userCount = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'user') {
      userCount++;
      for (let j = i + 1; j < messages.length; j++) {
        if (messages[j].role === 'assistant') {
          const userTime = new Date(msg.createdAt || msg.timestamp || 0).getTime();
          const assistantTime = new Date(messages[j].createdAt || messages[j].timestamp || 0).getTime();
          if (userTime > 0 && assistantTime > 0) {
            timings.push({ userOccurrenceFromTail: userCount, durationMs: assistantTime - userTime });
          }
          break;
        }
      }
    }
  }
  return timings;
}

/** 获取会话各轮次的计时信息 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { sessionKey } = (requestBody.body || requestBody) as { sessionKey?: string };
  if (!sessionKey) return { ok: false, error: '缺少 sessionKey 参数' };

  const manager = getGatewayManager();
  if (!manager.isConnected()) {
    return { timings: [] };
  }

  try {
    const result = await manager.rpc('sessions.preview', { sessionKey }, 8000) as Record<string, unknown> | unknown[];
    const messages = Array.isArray(result) ? result as Array<{ role: string; content?: string; createdAt?: string; timestamp?: number }> : ((result as Record<string, unknown>)?.messages ?? (result as Record<string, unknown>)?.history ?? []) as Array<{ role: string; content?: string; createdAt?: string; timestamp?: number }>;
    const timings = calculateTurnTimings(messages);
    return { timings };
  } catch {
    return { timings: [] };
  }
}
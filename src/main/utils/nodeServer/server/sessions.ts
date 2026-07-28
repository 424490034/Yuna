import { Request, Response } from 'express';

// 临时类型定义，后续可迁移到共享类型
interface SessionMessage {
  role: string;
  content: string;
  createdAt: string;
}

/**
 * 获取 session 的消息历史。
 * 当前为简化实现，返回空数组。后续接入实际数据源。
 */
async function getSessionMessages(_sessionKey: string): Promise<SessionMessage[]> {
  // TODO: 从实际数据源读取 session 消息
  return [];
}

/**
 * 计算轮次耗时。
 * 从后向前遍历消息，对每条 user 消息找到其后的第一条 assistant 消息计算耗时。
 */
function calculateTurnTimings(
  messages: SessionMessage[],
): Array<{ userOccurrenceFromTail: number; durationMs: number }> {
  const timings: Array<{ userOccurrenceFromTail: number; durationMs: number }> = [];
  let userCount = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg.role === 'user') {
      userCount++;
      for (let j = i + 1; j < messages.length; j++) {
        if (messages[j].role === 'assistant') {
          const durationMs =
            new Date(messages[j].createdAt).getTime() - new Date(msg.createdAt).getTime();
          timings.push({ userOccurrenceFromTail: userCount, durationMs });
          break;
        }
      }
    }
  }
  return timings;
}

/**
 * 处理轮次计时查询请求。
 */
export async function handleTurnTimings(req: Request, res: Response): Promise<void> {
  const { sessionKey } = req.body;
  const messages = await getSessionMessages(sessionKey);
  const timings = calculateTurnTimings(messages);
  res.json({ success: true, data: timings });
}
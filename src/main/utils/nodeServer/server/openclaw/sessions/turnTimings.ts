import type { LogicFuncProps } from '../../../router';

/** 获取会话各轮次的计时信息（由前端从历史记录中计算） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { sessionKey } = (requestBody.body || requestBody) as { sessionKey?: string };
  if (!sessionKey) return { ok: false, error: '缺少 sessionKey 参数' };
  // Return empty timings for now - the frontend will compute from history
  return { timings: [] };
}
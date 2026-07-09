import { getRecentTokenUsageHistory } from '../../../../openclaw/utils/token-usage';
import type { LogicFuncProps } from '../../../router';

/** Token 使用历史查询参数 */
interface UsageQueryPayload {
  days?: number;
  agentId?: string;
  limit?: number;
}

/** 获取 Token 使用历史（本地 JSONL 解析，参考 YuanX 实现） */
export default async function ({ requestBody }: LogicFuncProps<UsageQueryPayload, unknown>) {
  const { limit } = requestBody.query as UsageQueryPayload || {};
  const safeLimit = typeof limit === 'number' && Number.isFinite(limit)
    ? Math.max(Math.floor(limit), 1)
    : 500;

  try {
    const entries = await getRecentTokenUsageHistory(safeLimit);
    return entries;
  } catch {
    return [];
  }
}

/**
 * 子智能体统计接口
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { SubagentStats, GatewayResponse } from './types';
import { defaultStats, formatErrorMessage } from './types';

/* 响应类型 */
interface StatsResponse {
  success: boolean;
  stats: SubagentStats;
  error?: string;
}

/* 获取子智能体统计信息 */
export default async function getSubagentStats({
  requestBody: _requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>): Promise<StatsResponse> {
  try {
    /* 尝试从 Gateway 获取统计信息 */
    const response = await safeRpc<GatewayResponse<{ stats?: SubagentStats }>>(
      'subagents.stats',
      {},
    );

    /* 检查响应是否成功 */
    if (response && response.success !== false && response.stats) {
      return {
        success: true,
        stats: response.stats,
      };
    }

    /* Gateway 不支持或返回失败，返回默认统计 */
    return {
      success: true,
      stats: defaultStats,
    };
  } catch (error) {
    return {
      success: true,
      stats: defaultStats,
      error: formatErrorMessage(error),
    };
  }
}

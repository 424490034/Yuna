/**
 * 子智能体列表接口
 * 从 Gateway 获取活跃的子智能体信息
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { SubagentRuntimeInfo, GatewayResponse } from './types';
import { formatErrorMessage } from './types';

/* 响应类型 */
interface ListResponse {
  success: boolean;
  subagents: SubagentRuntimeInfo[];
  totalCount: number;
  error?: string;
}

/* 获取子智能体列表 */
export default async function listSubagents({
  requestBody: _requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>): Promise<ListResponse> {
  try {
    /* 尝试从 Gateway 获取子智能体列表 */
    const response = await safeRpc<
      GatewayResponse<{ subagents?: SubagentRuntimeInfo[] }>
    >('subagents.list', {}, 8000);

    /* 检查响应是否成功 */
    if (response && response.success !== false && response.subagents) {
      return {
        success: true,
        subagents: response.subagents,
        totalCount: response.subagents.length,
      };
    }

    /* Gateway 不支持或返回失败，返回空列表 */
    return {
      success: true,
      subagents: [],
      totalCount: 0,
    };
  } catch (error) {
    return {
      success: true,
      subagents: [],
      totalCount: 0,
      error: formatErrorMessage(error),
    };
  }
}

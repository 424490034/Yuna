/**
 * 子智能体关系图接口
 * 获取子智能体之间的调用关系
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { GraphData, GatewayResponse } from './types';
import { defaultGraphData, formatErrorMessage } from './types';

/* 响应类型 */
interface GraphResponse {
  success: boolean;
  graph: GraphData;
  error?: string;
}

/* 获取子智能体关系图 */
export default async function getSubagentGraph({
  requestBody: _requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>): Promise<GraphResponse> {
  try {
    /* 尝试从 Gateway 获取关系图 */
    const response = await safeRpc<GatewayResponse<{ graph?: GraphData }>>(
      'subagents.graph',
      {},
      8000,
    );

    /* 检查响应是否成功 */
    if (response && response.success !== false && response.graph) {
      return {
        success: true,
        graph: response.graph,
      };
    }

    /* Gateway 不支持或返回失败，返回默认图数据 */
    return {
      success: true,
      graph: defaultGraphData,
    };
  } catch (error) {
    return {
      success: false,
      graph: defaultGraphData,
      error: formatErrorMessage(error),
    };
  }
}

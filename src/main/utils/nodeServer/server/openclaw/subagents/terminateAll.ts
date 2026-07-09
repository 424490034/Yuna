/**
 * 终止所有子智能体接口
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { GatewayResponse } from './types';
import { formatErrorMessage } from './types';

/* 请求参数 */
interface TerminateAllParams {
  agentId?: string;
}

/* 响应类型 */
interface TerminateAllResponse {
  success: boolean;
  message?: string;
  error?: string;
}

/* 终止所有子智能体 */
export default async function terminateAllSubagents({
  requestBody,
}: LogicFuncProps<TerminateAllParams, unknown>): Promise<TerminateAllResponse> {
  const body = requestBody.body as TerminateAllParams | undefined;
  const { agentId } = body ?? {};

  try {
    /* 调用 Gateway 终止所有子智能体 */
    const response = await safeRpc<GatewayResponse>('subagents.terminateAll', {
      agentId,
    });

    /* 检查响应是否成功 */
    if (response && response.success !== false) {
      return {
        success: true,
        message: '所有子智能体已终止',
      };
    }

    return {
      success: false,
      error: response?.error || '终止失败',
    };
  } catch (error) {
    return {
      success: false,
      error: formatErrorMessage(error),
    };
  }
}

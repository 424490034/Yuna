/**
 * 终止子智能体接口
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { GatewayResponse } from './types';
import { formatErrorMessage, validateRequiredFields } from './types';

/* 请求参数 */
interface TerminateParams {
  runId: string;
  reason?: string;
}

/* 响应类型 */
interface TerminateResponse {
  success: boolean;
  message?: string;
  error?: string;
}

/* 终止子智能体 */
export default async function terminateSubagent({
  requestBody,
}: LogicFuncProps<TerminateParams, unknown>): Promise<TerminateResponse> {
  const body = requestBody.body as TerminateParams | undefined;
  const runId = body?.runId;
  const reason = body?.reason;

  /* 验证必填字段 */
  const validation = validateRequiredFields({ runId }, ['runId']);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
    };
  }

  try {
    /* 调用 Gateway 终止子智能体 */
    const response = await safeRpc<GatewayResponse>('subagents.terminate', {
      runId,
      reason,
    });

    /* 检查响应是否成功 */
    if (response && response.success !== false) {
      return {
        success: true,
        message: '子智能体已终止',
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

/**
 * 子智能体详情接口
 * 获取单个子智能体的详细信息
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { SubagentRuntimeInfo, GatewayResponse } from './types';
import { formatErrorMessage, validateRequiredFields } from './types';

/* 响应类型 */
interface DetailResponse {
  success: boolean;
  subagent?: SubagentRuntimeInfo;
  error?: string;
}

/* 请求参数 */
interface DetailParams {
  runId: string;
}

/* 获取子智能体详情 */
export default async function getSubagentDetail({
  requestBody,
}: LogicFuncProps<DetailParams, unknown>): Promise<DetailResponse> {
  const body = requestBody.body as DetailParams | undefined;
  const runId = body?.runId;

  /* 验证必填字段 */
  const validation = validateRequiredFields({ runId }, ['runId']);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
    };
  }

  try {
    /* 调用 Gateway 获取子智能体详情 */
    const response = await safeRpc<GatewayResponse<{ subagent?: SubagentRuntimeInfo }>>(
      'subagents.detail',
      { runId: runId! },
      8000,
    );

    /* 检查响应是否成功 */
    if (response && response.success !== false && response.subagent) {
      return {
        success: true,
        subagent: response.subagent,
      };
    }

    /* Gateway 不支持或返回失败 */
    return {
      success: false,
      error: response?.error || '子智能体不存在',
    };
  } catch (error) {
    return {
      success: false,
      error: formatErrorMessage(error),
    };
  }
}

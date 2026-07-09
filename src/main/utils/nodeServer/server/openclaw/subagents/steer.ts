/**
 * 引导子智能体接口
 * 向运行中的子智能体发送引导消息
 */
import { safeRpc } from '../instance';
import type { LogicFuncProps } from '../../../router';
import type { GatewayResponse } from './types';
import { formatErrorMessage, validateRequiredFields } from './types';

/* 请求参数 */
interface SteerParams {
  runId: string;
  message: string;
}

/* 响应类型 */
interface SteerResponse {
  success: boolean;
  message?: string;
  error?: string;
}

/* 引导子智能体 */
export default async function steerSubagent({
  requestBody,
}: LogicFuncProps<SteerParams, unknown>): Promise<SteerResponse> {
  const body = requestBody.body as SteerParams | undefined;
  const runId = body?.runId;
  const message = body?.message;

  /* 验证必填字段 */
  const validation = validateRequiredFields({ runId, message }, [
    'runId',
    'message',
  ]);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
    };
  }

  /* 验证 message 不为空字符串（此时 message 已通过验证，一定存在） */
  if (!message!.trim() || !message) {
    return {
      success: false,
      error: 'message 参数不能为空',
    };
  }

  try {
    /* 调用 Gateway 引导子智能体 */
    const response = await safeRpc<GatewayResponse>('subagents.steer', {
      runId,
      message: message.trim(),
    });

    /* 检查响应是否成功 */
    if (response && response.success !== false) {
      return {
        success: true,
        message: '引导消息已发送',
      };
    }

    return {
      success: false,
      error: response?.error || '引导失败',
    };
  } catch (error) {
    return {
      success: false,
      error: formatErrorMessage(error),
    };
  }
}

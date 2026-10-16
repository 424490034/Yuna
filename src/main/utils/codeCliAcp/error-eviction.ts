// info 终态错误驱逐规划：依错误分类决定是否清除持久化会话 id / 模型
// info session_not_found → 清 sid 并以新会话重建；模型不可用 → 清 model 与选择种子

import { classifyAcpError, type AcpErrorInput } from './acp-error';
import type { AcpErrorKind } from '../../../shared/types/codeCliAcp';

// info 驱逐规划结果
export interface EvictionPlan {
  // info 归一错误分类
  kind: AcpErrorKind;
  // info 是否清除持久化会话 id
  clearSessionId: boolean;
  // info 是否清除持久化模型与选择种子
  clearModel: boolean;
  // info 计算得到的用户提示（无则沿用原错误消息）
  message: string;
}

// info 判定模型不可用（消息/data 同时包含 model 与 not found/unsupported）
function isModelUnavailable(haystack: string): boolean {
  const lower = haystack.toLowerCase();
  if (!lower.includes('model')) {
    return false;
  }
  return lower.includes('not found') || lower.includes('unsupported') || lower.includes('model_not_found');
}

// info 由错误输入规划驱逐动作
export function planEviction(input: AcpErrorInput): EvictionPlan {
  const info = classifyAcpError(input);
  const haystack = `${input.message ?? ''} ${safeString(input.data)}`;
  const modelUnavailable = isModelUnavailable(haystack);
  return {
    kind: info.kind,
    clearSessionId: info.kind === 'session_not_found',
    clearModel: modelUnavailable,
    message: info.message,
  };
}

// info 把 data 序列化为可搜索文本
function safeString(data: unknown): string {
  if (data == null) {
    return '';
  }
  if (typeof data === 'string') {
    return data;
  }
  try {
    return JSON.stringify(data);
  } catch {
    return '';
  }
}

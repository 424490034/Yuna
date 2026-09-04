// info 统一流审批 HTTP 端点 — /ai/stream/approval
// info 供 HTTP 测试脚本与无 IPC 通道的调用方回传 edge 统一流工具审批决策
// info 与 IPC 通道（ai:tool-approval:respond）共用 resolveApprovalRespondPayload 决策函数，
// info 保证 waiter 前缀兼容（裸 chatId → edge:<id> → agent-session:<id>）与 registry 回落语义一致

import type { LogicFuncProps } from '../../router';
import {
  resolveApprovalRespondPayload,
} from '../../../../ipcRenderer/aiToolApproval';
import type { ToolApprovalRespondPayload } from '../../../ai/tools/_shared/approvalTypes';
import { aiLogger } from '../../../logger';

// info 审批回传请求体
export interface UnifiedStreamApprovalRequestBody {
  // info 会话主题标识（edge:<id> 或裸 chatId — 前缀兼容自动回退）
  topicId?: string;
  // info 审批唯一 ID（waiter 全 miss 时回落 registry dispatch 用）
  approvalId: string;
  // info 审批决策
  approved: boolean;
  // info 拒绝原因（可选）
  reason?: string;
  // info 用户修改后的工具入参（可选）
  updatedInput?: Record<string, unknown>;
}

// info 审批回传响应
export interface UnifiedStreamApprovalResponse {
  // info 决策是否已被某条通道接收
  ok: boolean;
  // info 匹配通道（waiter/registry/conversation/none — none 表示全 miss）
  matched: string;
}

// info 载荷校验（与 IPC 通道 validatePayload 等效的最小面：approvalId + approved）
function validateApprovalBody(
  raw: UnifiedStreamApprovalRequestBody,
): ToolApprovalRespondPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.approvalId !== 'string' || !raw.approvalId) return null;
  if (typeof raw.approved !== 'boolean') return null;
  return {
    approvalId: raw.approvalId,
    approved: raw.approved,
    reason: typeof raw.reason === 'string' ? raw.reason : undefined,
    updatedInput:
      typeof raw.updatedInput === 'object' && raw.updatedInput !== null
        ? raw.updatedInput
        : undefined,
    topicId: typeof raw.topicId === 'string' ? raw.topicId : undefined,
  };
}

// info 统一流审批回传 handler
export async function handleUnifiedStreamApproval(
  requestData: LogicFuncProps<UnifiedStreamApprovalResponse, UnifiedStreamApprovalRequestBody>,
): Promise<{ data: UnifiedStreamApprovalResponse }> {
  const {
    requestBody: { body },
  } = requestData;

  const payload = validateApprovalBody(body);
  if (!payload) {
    aiLogger.warn('[unifiedStreamApproval] 无效的审批响应载荷');
    return { data: { ok: false, matched: 'none' } };
  }

  aiLogger.info(
    `[unifiedStreamApproval] 收到审批回传: approvalId=${payload.approvalId}, approved=${payload.approved}, topicId=${payload.topicId ?? '无'}`,
  );

  const result = await resolveApprovalRespondPayload(payload);
  return { data: { ok: result.ok, matched: result.matched } };
}

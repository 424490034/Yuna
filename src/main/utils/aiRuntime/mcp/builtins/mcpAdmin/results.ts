// info MCP 管理工具结果与审计组装
// info 统一生成成功/失败结果，审计只记录脱敏字段，凭证永不进入本结构

import type {
  McpAdminAction,
  McpAdminApprovalMode,
  McpAdminAuditEntry,
  McpAdminDeps,
  McpAdminErrorCode,
  McpAdminInstallPlan,
  McpAdminResult,
} from './types';
import { createAuditId } from './runtime';
import { redactUrlForAudit } from './validation';

// info 记录失败审计并返回失败结果
export function finalizeFailure(params: {
  action: McpAdminAction;
  name?: string;
  plan?: McpAdminInstallPlan;
  serverId?: string;
  errorCode: McpAdminErrorCode;
  error: string;
  deps: McpAdminDeps;
  startedAt: number;
  now: number;
  outcome?: 'failure' | 'rejected' | 'throttled';
  approvalMode?: McpAdminApprovalMode;
}): McpAdminResult {
  const auditId = createAuditId();
  const durationMs = Math.max(0, params.now - params.startedAt);
  const entry: McpAdminAuditEntry = {
    auditId,
    action: params.action,
    name: params.name ?? '',
    outcome: params.outcome ?? 'failure',
    errorCode: params.errorCode,
    ...(params.approvalMode ? { approvalMode: params.approvalMode } : {}),
    durationMs,
    timestamp: params.now,
    ...(params.plan
      ? {
          transport: params.plan.transport,
          ...(params.plan.command ? { command: params.plan.command } : {}),
          ...(params.plan.url ? { url: redactUrlForAudit(params.plan.url) } : {}),
          scope: params.plan.scope,
          riskLevel: params.plan.risk.level,
        }
      : {}),
    ...(params.serverId ? { serverId: params.serverId } : {}),
  };
  params.deps.audit(entry);
  return {
    ok: false,
    action: params.action,
    auditId,
    durationMs,
    errorCode: params.errorCode,
    error: params.error,
    ...(params.approvalMode ? { approvalMode: params.approvalMode } : {}),
    ...(params.name ? { name: params.name } : {}),
    ...(params.serverId ? { serverId: params.serverId } : {}),
    ...(params.plan ? { risk: params.plan.risk } : {}),
    ...(params.errorCode === 'approval_denied' ? { needsApproval: true } : {}),
  };
}

// info 记录成功审计并返回成功结果
export function finalizeSuccess(params: {
  action: McpAdminAction;
  name: string;
  serverId: string;
  status: McpAdminResult['status'];
  toolCount: number;
  plan: McpAdminInstallPlan;
  deps: McpAdminDeps;
  startedAt: number;
  now: number;
  outcome: 'success' | 'idempotent';
  approvalMode?: McpAdminApprovalMode;
}): McpAdminResult {
  const auditId = createAuditId();
  const durationMs = Math.max(0, params.now - params.startedAt);
  const entry: McpAdminAuditEntry = {
    auditId,
    action: params.action,
    name: params.name,
    transport: params.plan.transport,
    ...(params.approvalMode ? { approvalMode: params.approvalMode } : {}),
    ...(params.plan.command ? { command: params.plan.command } : {}),
    ...(params.plan.url ? { url: redactUrlForAudit(params.plan.url) } : {}),
    scope: params.plan.scope,
    riskLevel: params.plan.risk.level,
    outcome: params.outcome,
    serverId: params.serverId,
    toolCount: params.toolCount,
    durationMs,
    timestamp: params.now,
  };
  params.deps.audit(entry);
  return {
    ok: true,
    action: params.action,
    name: params.name,
    serverId: params.serverId,
    status: params.status,
    toolCount: params.toolCount,
    risk: params.plan.risk,
    ...(params.approvalMode ? { approvalMode: params.approvalMode } : {}),
    auditId,
    durationMs,
  };
}

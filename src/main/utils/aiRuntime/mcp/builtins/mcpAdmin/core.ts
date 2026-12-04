// info MCP 管理工具入口编排
// info 审批档安装：校验 → 审批确认 → 写配置 → 启动握手 → 刷新工具 → 失败回滚
// info 依赖通过 McpAdminDeps 注入，便于复用真实 McpService 并在单测中替换替身

import type {
  McpAdminApprovalMode,
  McpAdminDeps,
  McpAdminInstallInput,
  McpAdminResult,
  McpAdminRuntimeState,
  McpAdminUninstallInput,
} from './types';
import { INSTALL_COOLDOWN_MS, resolveNow } from './runtime';
import { finalizeFailure } from './results';
import { executeInstall } from './install';
import { executeUninstall } from './uninstall';
import {
  isValidServerName,
  normalizeServerName,
  validateInstallInput,
} from './validation';

// info 运行时基础能力对外转发（状态工厂/超时包裹/冷却窗口供工具入口与测试引用）
export { INSTALL_COOLDOWN_MS, createMcpAdminRuntimeState, withTimeout } from './runtime';

// info 安装入口：校验、审批确认、节流、并发去重后进入主流程
export async function runMcpInstall(
  input: McpAdminInstallInput,
  deps: McpAdminDeps,
  state: McpAdminRuntimeState,
): Promise<McpAdminResult> {
  const now = resolveNow(deps);
  const startedAt = now();
  const validation = validateInstallInput(input);
  if (!validation.ok) {
    return finalizeFailure({
      action: 'install',
      name: typeof input.name === 'string' ? input.name.trim() : undefined,
      errorCode: validation.errorCode,
      error: validation.error,
      deps,
      startedAt,
      now: now(),
    });
  }

  const plan = validation.plan;

  // info 审批方式：开启全自主档且命中白名单时免审批，其余保持逐次审批
  const approvalMode: McpAdminApprovalMode =
    deps.isAutonomousAllowed?.(plan) === true ? 'autonomous' : 'user';

  // info 审批确认：全自主免审跳过；生产缺省放行（既有 ToolRegistry.needsApproval 已完成审批），测试注入拒绝
  if (approvalMode !== 'autonomous' && deps.confirm) {
    let approved = false;
    try {
      approved = await deps.confirm(plan);
    } catch {
      approved = false;
    }
    if (!approved) {
      return finalizeFailure({
        action: 'install',
        name: plan.name,
        plan,
        approvalMode,
        errorCode: 'approval_denied',
        error: '安装未获用户批准，未写入任何配置',
        deps,
        startedAt,
        now: now(),
        outcome: 'rejected',
      });
    }
  }

  const key = `install:${normalizeServerName(plan.name)}`;
  // info 并发去重：同名安装复用同一进行中任务
  const inflight = state.inflight.get(key);
  if (inflight) {
    return inflight;
  }

  // info 安装节流：冷却窗口内拒绝重复安装
  const lastAttempt = state.lastAttemptAt.get(key);
  if (typeof lastAttempt === 'number' && now() - lastAttempt < INSTALL_COOLDOWN_MS) {
    const remainSeconds = Math.ceil((INSTALL_COOLDOWN_MS - (now() - lastAttempt)) / 1000);
    return finalizeFailure({
      action: 'install',
      name: plan.name,
      plan,
      approvalMode,
      errorCode: 'rate_limited',
      error: `安装节流中，请在 ${remainSeconds} 秒后重试`,
      deps,
      startedAt,
      now: now(),
      outcome: 'throttled',
    });
  }
  state.lastAttemptAt.set(key, now());

  const task = executeInstall({ plan, deps, startedAt, approvalMode });
  state.inflight.set(key, task);
  try {
    return await task;
  } finally {
    state.inflight.delete(key);
  }
}

// info 卸载入口：定位配置、保护内置/插件/IDE 来源后删除并清理运行时
export async function runMcpUninstall(
  input: McpAdminUninstallInput,
  deps: McpAdminDeps,
  state: McpAdminRuntimeState,
): Promise<McpAdminResult> {
  const now = resolveNow(deps);
  const startedAt = now();
  const targetName = typeof input.name === 'string' ? input.name.trim() : '';
  const targetId = typeof input.serverId === 'string' ? input.serverId.trim() : '';

  if (!targetName && !targetId) {
    return finalizeFailure({
      action: 'uninstall',
      errorCode: 'invalid_name',
      error: '必须提供 name 或 serverId',
      deps,
      startedAt,
      now: now(),
    });
  }
  if (targetName && !isValidServerName(targetName)) {
    return finalizeFailure({
      action: 'uninstall',
      name: targetName,
      errorCode: 'invalid_name',
      error: 'name 需以字母或数字开头，仅允许字母数字与 _ . : -，长度不超过 100',
      deps,
      startedAt,
      now: now(),
    });
  }

  const key = `uninstall:${targetId || normalizeServerName(targetName)}`;
  // info 并发去重：同一目标卸载复用同一进行中任务
  const inflight = state.inflight.get(key);
  if (inflight) {
    return inflight;
  }

  const task = executeUninstall({ targetName, targetId, deps, startedAt });
  state.inflight.set(key, task);
  try {
    return await task;
  } finally {
    state.inflight.delete(key);
  }
}

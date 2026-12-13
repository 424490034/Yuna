/**
 * Eval 域 — 默认关闭；启用后通过宿主服务执行、重置与查询审批。
 */

import {
  createEvalHostService,
  type EvalHostService,
} from '../../../../aiRuntime/ide/eval/evalHostServiceCore';
import { recordAgentCall } from '../../../../aiRuntime/ide/chat/commit/changeJournalService';
import type { EvalSettings } from '../../../../aiRuntime/ide/eval/evalSettingsCore';
import {
  resolveEvalSettings,
} from '../../../../aiRuntime/ide/eval/evalSettingsResolveCore';
import {
  EvalSettingsValidationError,
} from '../../../../aiRuntime/ide/eval/evalSettingsResolveTypes';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
  type Phase7DomainDefinition,
} from './types';
import {
  isRecord,
  readBoundedNumber,
  readOptionalString,
  readRequiredString,
} from './support';

/** 当前活跃的宿主服务与配置键 */
let activeHost: { key: string; service: EvalHostService } | null = null;

/**
 * 审批限制：单次 RPC 无法在 run 等待期间回调交互审批。
 * 调用方需并发轮询 approvals 并通过 approve/deny 处理待审批记录，
 * 否则工具审批会在 TTL 到期后失败；未启用工具策略时始终无工具访问。
 */

/** 解析 Eval 设置并把校验错误映射为结构化失败 */
function readEvalSettings(
  payload: Record<string, unknown>,
  baseDir: string,
): EvalSettings {
  try {
    return resolveEvalSettings({
      stored: isRecord(payload.settings) ? payload.settings : undefined,
      baseDir,
    });
  } catch (error) {
    if (error instanceof EvalSettingsValidationError) {
      throw new Phase7RuntimeDomainError('invalid-payload', error.message);
    }
    throw error;
  }
}

/** 读取显式基准目录，缺省使用进程工作目录 */
function readBaseDir(payload: Record<string, unknown>): string {
  return readOptionalString(payload, 'baseDir') ?? process.cwd();
}

/** 生成宿主服务配置键，设置变化时重建服务 */
function buildSettingsKey(settings: EvalSettings, baseDir: string): string {
  return JSON.stringify({ settings, baseDir });
}

/** 确保宿主服务已创建并匹配当前设置 */
function ensureHost(payload: Record<string, unknown>): EvalHostService {
  /** 相对路径基准目录 */
  const baseDir = readBaseDir(payload);
  /** 解析后的设置 */
  const settings = readEvalSettings(payload, baseDir);
  if (!settings.enabled) {
    throw new Phase7RuntimeDomainError('disabled', 'eval is disabled');
  }
  /** 配置键 */
  const key = buildSettingsKey(settings, baseDir);
  if (activeHost && activeHost.key === key) {
    return activeHost.service;
  }
  activeHost?.service.dispose();
  activeHost = { key, service: createEvalHostService({ settings, baseDir }) };
  return activeHost.service;
}

/** 读取 Eval 设置状态（只读，不启动内核） */
function readEvalStatus(context: Phase7DomainContext): Record<string, unknown> {
  /** 相对路径基准目录 */
  const baseDir = readBaseDir(context.payload);
  /** 归一化后的 Eval 设置 */
  const settings = readEvalSettings(context.payload, baseDir);
  /** 当前设置对应的配置键 */
  const key = buildSettingsKey(settings, baseDir);
  /** 与当前设置匹配的运行时状态 */
  const runtime = activeHost && activeHost.key === key ? activeHost.service.status() : null;
  return {
    domain: 'eval',
    enabled: settings.enabled,
    language: settings.language,
    perCellTimeoutMs: settings.perCellTimeoutMs,
    idleTimeoutMs: settings.idleTimeoutMs,
    totalBudgetMs: settings.totalBudgetMs,
    outputLimits: settings.outputLimits,
    memoryLimitBytes: settings.memoryLimitBytes,
    maxCells: settings.maxCells,
    maxToolCalls: settings.maxToolCalls,
    maxCodeBytes: settings.maxCodeBytes,
    maxPreludeBytes: settings.maxPreludeBytes,
    approvalTtlMs: settings.approvalTtlMs,
    allowedRoots: settings.allowedRoots,
    envPassthrough: settings.envPassthrough,
    toolPolicy: settings.toolPolicy,
    runtime,
  };
}

/** 执行一次 JS/Python 单元格 */
async function runEval(context: Phase7DomainContext): Promise<Record<string, unknown>> {
  /** 当前宿主服务 */
  const service = ensureHost(context.payload);
  /** 待执行代码 */
  const code = readRequiredString(context.payload, 'code');
  if (Buffer.byteLength(code, 'utf8') > service.settings.maxCodeBytes) {
    throw new Phase7RuntimeDomainError('invalid-payload', 'code exceeds maxCodeBytes');
  }
  /** 可选单元格标识 */
  const cellId = readOptionalString(context.payload, 'cellId');
  /** 可选文件名 */
  const filename = readOptionalString(context.payload, 'filename');
  /** 可选单次超时 */
  const timeoutMs = readBoundedNumber(context.payload, 'timeoutMs', 1, 600_000);
  /** 运行起点（选择性提交按调用时间窗归因 eval 改动） */
  const startedAt = Date.now();
  /** 运行结果 */
  const result = await service.run({
    code,
    ...(cellId ? { cellId } : {}),
    ...(filename ? { filename } : {}),
    ...(timeoutMs ? { timeoutMs } : {}),
  });
  /** eval 写入追踪的被改文件（采集失败返回空，不阻断运行结果） */
  const touchedFiles = await service.touchedFiles().catch(() => []);
  // info 有会话线程时登记调用时间窗，使 eval 期间的改动并入选择性提交归属
  const threadId = readOptionalString(context.payload, 'threadId');
  if (threadId) {
    try {
      recordAgentCall(threadId, {
        agent: readOptionalString(context.payload, 'agent') ?? 'main',
        tool: 'eval',
        start: startedAt,
        end: Date.now(),
        label: filename ?? cellId ?? 'eval cell',
      });
    } catch {
      // info 归因写入失败不阻断 eval 运行结果
    }
  }
  return { domain: 'eval', result, touchedFiles, runtime: service.status() };
}

/** 重置当前宿主会话与审批账本 */
function resetEval(): Record<string, unknown> {
  if (!activeHost) {
    return { domain: 'eval', reset: false, reason: 'not-created' };
  }
  activeHost.service.reset();
  return { domain: 'eval', reset: true, runtime: activeHost.service.status() };
}

/** 读取待审批与审计快照 */
function readApprovals(): Record<string, unknown> {
  if (!activeHost) {
    return { domain: 'eval', pending: [], audit: [] };
  }
  return {
    domain: 'eval',
    pending: activeHost.service.pendingApprovals(),
    audit: activeHost.service.audit(),
  };
}

/** 批准或拒绝单个审批请求 */
function decideApproval(
  context: Phase7DomainContext,
  approve: boolean,
): Record<string, unknown> {
  /** 审批请求标识 */
  const requestId = readRequiredString(context.payload, 'requestId');
  /** 可选决策说明 */
  const reason = readOptionalString(context.payload, 'reason');
  if (!activeHost) {
    return { domain: 'eval', approval: null };
  }
  /** 审批结果 */
  const approval = approve
    ? activeHost.service.approve(requestId, reason)
    : activeHost.service.deny(requestId, reason);
  return { domain: 'eval', approval };
}

/** 批准指定审批请求 */
function approveEval(context: Phase7DomainContext): Record<string, unknown> {
  return decideApproval(context, true);
}

/** 拒绝指定审批请求 */
function denyEval(context: Phase7DomainContext): Record<string, unknown> {
  return decideApproval(context, false);
}

/** Eval 域动作表 */
const evalActions: Record<string, Phase7DomainAction> = {
  status: readEvalStatus,
  health: readEvalStatus,
  run: runEval,
  reset: resetEval,
  approvals: readApprovals,
  approve: approveEval,
  deny: denyEval,
};

/** Eval 域定义 */
export const evalDomain: Phase7DomainDefinition = { actions: evalActions };

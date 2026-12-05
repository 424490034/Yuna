/**
 * 工作区钩子服务：读取 `.yuna/hooks.json`、审批状态与执行接线。
 *
 * 口径：
 * - 钩子默认关闭，由设置在调用方门控；
 * - 配置变化后审批自动失效，首次执行需通过会话内审批门；
 * - 钩子异常只记录错误，不阻断主流程。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  HookTimeoutSignal,
  runHooks,
  type HookDefinition,
  type HookPayload,
} from '../../core/hookContractCore';
import {
  grantHooksApproval,
  hooksApprovalKey,
  isHooksApproved,
  revokeWorkspaceApprovals,
  type HooksApprovalState,
} from './hooksApprovalCore';
import {
  createEmptyHooksConfig,
  hooksConfigHash,
  parseHooksConfig,
  selectHooksForTool,
  type HookConfigEntry,
  type HooksConfig,
} from './hooksConfigCore';
import { runHookEntry, type HookExecutor, type HookExecutionPayload } from './hooksRunCore';
import { createChildProcessHookExecutor } from './hooksRunner';
import { readHooksApprovalState, writeHooksApprovalState } from './hooksStateStore';
import { discardHookContext } from './hookContextCore';
import { aiLogger } from '../../../logger';

/** 插件钩子条目提供器（由插件管理器注册） */
export type PluginHookEntriesProvider = (
  workspaceRoot: string | null,
) => Promise<HookConfigEntry[]>;

/** 模块级插件钩子提供器（未注册时为空） */
let pluginHookEntriesProvider: PluginHookEntriesProvider | null = null;

/** 注册插件钩子条目提供器（插件管理器初始化时调用） */
export function configurePluginHookEntriesProvider(
  provider: PluginHookEntriesProvider | null,
): void {
  pluginHookEntriesProvider = provider;
}

/** 读取插件钩子条目（提供器异常降级为空，不影响工作区钩子） */
async function loadPluginHookEntries(
  workspaceRoot: string | null,
): Promise<HookConfigEntry[]> {
  if (!pluginHookEntriesProvider) {
    return [];
  }
  try {
    return await pluginHookEntriesProvider(workspaceRoot);
  } catch {
    return [];
  }
}

/** 工作区钩子配置相对路径 */
export const WORKSPACE_HOOKS_DIR = '.yuna';
/** 工作区钩子配置文件名 */
export const WORKSPACE_HOOKS_FILE = 'hooks.json';

/** 工作区钩子配置读取结论 */
export interface WorkspaceHooksConfigResult {
  /** 配置文件绝对路径（无工作区为 null） */
  configPath: string | null;
  /** 文件是否存在 */
  exists: boolean;
  /** 归一化配置 */
  config: HooksConfig;
  /** 配置指纹 */
  configHash: string;
  /** 解析错误 */
  errors: string[];
}

/** 钩子状态快照（面板与审批门数据源） */
export interface WorkspaceHooksStatus extends WorkspaceHooksConfigResult {
  /** 工作区根 */
  workspaceRoot: string | null;
  /** 设置是否启用钩子 */
  enabled: boolean;
  /** 当前配置是否已审批 */
  approved: boolean;
}

/** 审批门入参 */
export interface EnsureHooksApprovedParams {
  /** 工作区根 */
  workspaceRoot: string | null;
  /** 配置指纹 */
  configHash: string;
  /** 钩子数量 */
  hookCount: number;
  /** 会话内审批请求（返回 true 视为批准） */
  requestApproval: () => Promise<boolean>;
  /** 审批文件覆盖路径（测试用） */
  approvalPath?: string;
}

/**
 * 解析工作区钩子配置文件路径
 *
 * @param workspaceRoot 工作区根
 * @returns 配置文件绝对路径；无工作区返回 null
 */
export function resolveWorkspaceHooksConfigPath(workspaceRoot: string | null): string | null {
  if (!workspaceRoot?.trim()) {
    return null;
  }
  return path.join(path.resolve(workspaceRoot), WORKSPACE_HOOKS_DIR, WORKSPACE_HOOKS_FILE);
}

/**
 * 读取工作区钩子配置
 *
 * @param workspaceRoot 工作区根
 * @returns 配置结论（缺失/损坏均降级为空配置并带原因）
 */
export async function readWorkspaceHooksConfig(
  workspaceRoot: string | null,
): Promise<WorkspaceHooksConfigResult> {
  const configPath = resolveWorkspaceHooksConfigPath(workspaceRoot);
  // info 插件钩子贡献并入工作区配置（Provider 未注册时为空，行为不变）
  const pluginEntries = await loadPluginHookEntries(workspaceRoot);
  /** 合并插件钩子并重算指纹（插件条目变化同样触发重新审批） */
  const mergeWithPlugins = (config: HooksConfig): { config: HooksConfig; configHash: string } => {
    if (pluginEntries.length === 0) {
      return { config, configHash: hooksConfigHash(config) };
    }
    // info 合并插件条目时保留工作区失败策略与熔断配置
    const merged: HooksConfig = { ...config, hooks: [...config.hooks, ...pluginEntries] };
    return { config: merged, configHash: hooksConfigHash(merged) };
  };
  if (!configPath) {
    return { configPath: null, exists: false, config: createEmptyHooksConfig(), configHash: '', errors: [] };
  }
  let raw: string;
  try {
    raw = await fs.readFile(configPath, 'utf8');
  } catch {
    const merged = mergeWithPlugins(createEmptyHooksConfig());
    return { configPath, exists: false, ...merged, errors: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown;
  } catch (error) {
    const merged = mergeWithPlugins(createEmptyHooksConfig());
    const message = error instanceof Error ? error.message : String(error);
    return { configPath, exists: true, ...merged, errors: [`JSON 解析失败：${message}`] };
  }
  const result = parseHooksConfig(parsed);
  const merged = mergeWithPlugins(result.config);
  return { configPath, exists: true, ...merged, errors: result.errors };
}

/**
 * 读取工作区钩子状态（含设置开关与审批状态）
 *
 * @param params 工作区、设置开关与审批文件覆盖路径
 * @returns 钩子状态快照
 */
export async function readWorkspaceHooksStatus(params: {
  workspaceRoot: string | null;
  enabled: boolean;
  approvalPath?: string;
}): Promise<WorkspaceHooksStatus> {
  const config = await readWorkspaceHooksConfig(params.workspaceRoot);
  const approved = await isWorkspaceHooksApproved({
    workspaceRoot: params.workspaceRoot,
    configHash: config.configHash,
    approvalPath: params.approvalPath,
  });
  return { ...config, workspaceRoot: params.workspaceRoot, enabled: params.enabled, approved };
}

/**
 * 判断指定配置是否已审批
 *
 * @param params 工作区、配置指纹与审批文件覆盖路径
 * @returns 是否已审批
 */
export async function isWorkspaceHooksApproved(params: {
  workspaceRoot: string | null;
  configHash: string;
  approvalPath?: string;
}): Promise<boolean> {
  if (!params.configHash) {
    return false;
  }
  const state = await readHooksApprovalState(params.approvalPath);
  return isHooksApproved(state, { workspaceRoot: params.workspaceRoot, configHash: params.configHash });
}

/**
 * 首次执行审批：未审批时请求会话内审批并落盘
 *
 * @param params 工作区、配置指纹、钩子数量与审批请求
 * @returns 是否可作为已审批执行
 */
export async function ensureHooksApproved(params: EnsureHooksApprovedParams): Promise<boolean> {
  if (!hooksApprovalKey({ workspaceRoot: params.workspaceRoot, configHash: params.configHash })) {
    return false;
  }
  const state = await readHooksApprovalState(params.approvalPath);
  if (isHooksApproved(state, { workspaceRoot: params.workspaceRoot, configHash: params.configHash })) {
    return true;
  }
  const granted = await params.requestApproval();
  if (!granted) {
    return false;
  }
  const next = grantHooksApproval(state, {
    workspaceRoot: params.workspaceRoot,
    configHash: params.configHash,
    hookCount: params.hookCount,
  });
  await writeHooksApprovalState(next, params.approvalPath);
  return true;
}

/**
 * 清除工作区审批记录
 *
 * @param params 工作区与审批文件覆盖路径
 * @returns 清除后的审批状态
 */
export async function clearWorkspaceHooksApproval(params: {
  workspaceRoot: string | null;
  approvalPath?: string;
}): Promise<HooksApprovalState> {
  const state: HooksApprovalState = await readHooksApprovalState(params.approvalPath);
  const next = revokeWorkspaceApprovals(state, params.workspaceRoot);
  await writeHooksApprovalState(next, params.approvalPath);
  return next;
}

/**
 * 构建钩子执行定义（供 `runHooks` 使用）
 *
 * @param params 钩子条目、工作区、会话与执行器
 * @returns 钩子定义数组
 */
export function buildHookDefinitions(params: {
  entries: readonly HookConfigEntry[];
  workspaceRoot: string;
  sessionId: string;
  executor?: HookExecutor;
  signal?: AbortSignal;
}): HookDefinition[] {
  const executor = params.executor ?? createChildProcessHookExecutor();
  return params.entries.map((entry) => ({
    name: entry.name,
    kind: entry.kind,
    timeoutMs: entry.timeoutMs,
    handler: async (payload: HookPayload) => {
      const executionPayload: HookExecutionPayload = {
        hook: entry.name,
        kind: entry.kind,
        ...(payload.toolName ? { toolName: payload.toolName } : {}),
        ...(payload.input !== undefined ? { input: payload.input } : {}),
        ...(payload.result !== undefined ? { result: payload.result } : {}),
        sessionId: params.sessionId,
        workspaceRoot: params.workspaceRoot,
      };
      const outcome = await runHookEntry({
        entry,
        payload: executionPayload,
        cwd: params.workspaceRoot,
        executor,
        ...(params.signal ? { signal: params.signal } : {}),
      });
      if (outcome.error) {
        // info 执行器超时统一抛超时信号，避免被上层归类为普通异常
        throw outcome.timedOut ? new HookTimeoutSignal(outcome.error) : new Error(outcome.error);
      }
      if (outcome.result) {
        return outcome.result;
      }
      return outcome.note ? { note: outcome.note } : undefined;
    },
  }));
}

/**
 * 加载指定工具命中的钩子定义
 *
 * @param params 工作区、会话、工具名与类型
 * @returns 钩子定义数组
 */
export async function loadHookDefinitionsForTool(params: {
  workspaceRoot: string;
  sessionId: string;
  kind: 'pre-tool' | 'post-tool' | 'session-end' | 'pre-shutdown';
  toolName?: string;
  executor?: HookExecutor;
  signal?: AbortSignal;
}): Promise<HookDefinition[]> {
  const config = await readWorkspaceHooksConfig(params.workspaceRoot);
  const entries = selectHooksForTool(config.config, params.kind, params.toolName ?? '');
  if (entries.length === 0) {
    return [];
  }
  return buildHookDefinitions({
    entries,
    workspaceRoot: params.workspaceRoot,
    sessionId: params.sessionId,
    ...(params.executor ? { executor: params.executor } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
}

/**
 * 执行会话结束钩子
 *
 * @param params 工作区、会话与执行器
 * @returns 执行结论（异常隔离）
 */
export async function runSessionEndHooks(params: {
  workspaceRoot: string;
  sessionId: string;
  executor?: HookExecutor;
  signal?: AbortSignal;
}): Promise<{ errors: Array<{ name: string; message: string }>; notes: string[] }> {
  const hooks = await loadHookDefinitionsForTool({
    workspaceRoot: params.workspaceRoot,
    sessionId: params.sessionId,
    kind: 'session-end',
    ...(params.executor ? { executor: params.executor } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
  if (hooks.length === 0) {
    return { errors: [], notes: [] };
  }
  const result = await runHooks('session-end', hooks, { sessionId: params.sessionId });
  discardHookContext(
    (message, data) => aiLogger.warn(`[ide-hooks] ${message}`, data),
    'session-end',
    result.additionalContext,
    { sessionId: params.sessionId },
  );
  const notes = result.results
    .map((entry) => entry.result?.note)
    .filter((note): note is string => typeof note === 'string' && note.length > 0);
  return { errors: result.errors, notes };
}

/** 退出前钩子执行结论 */
export interface PreShutdownHookResult {
  /** 是否允许退出（任一钩子显式拒绝即为 false） */
  allowed: boolean;
  /** 拒绝退出的钩子名 */
  blockedBy?: string;
  /** 拒绝说明 */
  reason?: string;
  /** 钩子异常（不阻断退出） */
  errors: Array<{ name: string; message: string }>;
}

/**
 * 执行退出前钩子：任一钩子返回 allow=false 即否决本次退出
 *
 * @param params 工作区、会话、配置与执行器
 * @returns 退出前钩子结论（异常已隔离）
 */
export async function runPreShutdownHooks(params: {
  workspaceRoot: string;
  sessionId: string;
  config?: HooksConfig;
  executor?: HookExecutor;
  signal?: AbortSignal;
}): Promise<PreShutdownHookResult> {
  const config = params.config ?? (await readWorkspaceHooksConfig(params.workspaceRoot)).config;
  const entries = selectHooksForTool(config, 'pre-shutdown', '');
  if (entries.length === 0) {
    return { allowed: true, errors: [] };
  }
  const hooks = buildHookDefinitions({
    entries,
    workspaceRoot: params.workspaceRoot,
    sessionId: params.sessionId,
    ...(params.executor ? { executor: params.executor } : {}),
    ...(params.signal ? { signal: params.signal } : {}),
  });
  const result = await runHooks('pre-shutdown', hooks, { sessionId: params.sessionId });
  discardHookContext(
    (message, data) => aiLogger.warn(`[ide-hooks] ${message}`, data),
    'pre-shutdown',
    result.additionalContext,
    { sessionId: params.sessionId },
  );
  return {
    allowed: result.allowed,
    ...(result.blockedBy ? { blockedBy: result.blockedBy } : {}),
    ...(result.reason ? { reason: result.reason } : {}),
    errors: result.errors,
  };
}

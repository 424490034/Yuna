// info Claude Agent SDK 工具权限桥接
// info 实现 canUseTool 回调、PreToolUse hooks 和工具定义映射
// info 适配 SDK 的工具权限控制接口

import { resolve, relative, isAbsolute as pathIsAbsolute } from 'path'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { ToolPolicySnapshot as CoreToolPolicySnapshot } from '../../core/tools/ToolPolicySnapshot'
import { getToolRegistry } from '../../core/tools'
import { getSteerHolder, type PreToolUseHook } from './types'
import type { ToolPolicySnapshot } from './types'
import { wrapSteerReminder } from './steerReminder'
import { aiLogger } from '../../../logger'

const logger = aiLogger

// info ToolApprovalRegistry 接口定义（适配 Claude Agent SDK 权限控制）
interface ToolApprovalRegistry {
  register(entry: {
    approvalId: string
    sessionId: string
    toolCallId: string
    toolName: string
    originalInput: Record<string, unknown>
    resolve: (result: PermissionResult) => void
    signal?: AbortSignal
  }): void
}

// info SDK 工具定义类型（映射 ToolEntry → SDK 格式）
interface SdkToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

// info ============ ToolPolicySnapshot 快照管理 ============

// info 默认全局 sessionId（向后兼容无 sessionId 的调用）
const DEFAULT_SESSION_ID = '__default_session__';

// info 最大缓存的会话快照数量（超出时按 LRU 淘汰最久未访问的会话）
const MAX_SESSION_SNAPSHOTS = 50;

// info 单个会话的工具策略状态
interface SessionPolicyState {
  // info 当前快照
  snapshot: ToolPolicySnapshot;
  // info 最近一次访问的逻辑序号（单调递增，用于 LRU 淘汰）
  // info 使用序号而非时间戳，避免系统时钟精度问题导致误淘汰
  lastAccessSeq: number;
}

// info 工具策略快照管理器
// info 按 sessionId 隔离快照，支持并发会话独立策略
// info 内置 LRU 淘汰，限制最大缓存会话数
export class ToolPolicySnapshotManager {
  // info 按 sessionId 存储的策略状态表
  private readonly sessions = new Map<string, SessionPolicyState>();
  // info 全局版本号（每次创建/更新快照递增）
  private globalVersion = 0;
  // info 全局访问序号（每次访问递增，用于 LRU 排序）
  private accessCounter = 0;

  constructor(private readonly maxSessions = MAX_SESSION_SNAPSHOTS) {}

  // info 分配下一个访问序号（单调递增，保证 LRU 排序稳定）
  private nextAccessSeq(): number {
    return ++this.accessCounter;
  }

  // info 获取指定会话的快照（不存在时返回 null）
  // info 同时更新最近访问序号，用于 LRU 淘汰
  getSnapshot(sessionId: string = DEFAULT_SESSION_ID): ToolPolicySnapshot | null {
    const state = this.sessions.get(sessionId);
    if (!state) {
      return null;
    }
    // info 更新访问序号，标记为最近使用
    state.lastAccessSeq = this.nextAccessSeq();
    return state.snapshot;
  }

  // info 获取或创建指定会话的快照
  // info 已存在时若策略发生变更则热更新，否则保持原快照
  ensureSnapshot(
    sessionId: string,
    params: {
      permissionMode: string;
      rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
    },
  ): ToolPolicySnapshot {
    const targetSessionId = sessionId || DEFAULT_SESSION_ID;
    const existing = this.sessions.get(targetSessionId);

    if (existing) {
      // info 已存在：若策略变更则热更新，否则原样返回
      if (
        this.hasPolicyChanged(existing.snapshot, params)
      ) {
        existing.snapshot = this.buildSnapshot(params);
      }
      existing.lastAccessSeq = this.nextAccessSeq();
      return existing.snapshot;
    }

    // info 不存在：创建新快照并缓存
    const snapshot = this.buildSnapshot(params);
    this.sessions.set(targetSessionId, {
      snapshot,
      lastAccessSeq: this.nextAccessSeq(),
    });
    // info 超过上限时淘汰最久未访问的会话
    this.evictIfNeeded();
    return snapshot;
  }

  // info 强制更新指定会话的快照（无论是否变更）
  // info 不存在时创建新快照
  updateSnapshot(
    sessionId: string,
    params: {
      permissionMode: string;
      rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
    },
  ): ToolPolicySnapshot {
    const targetSessionId = sessionId || DEFAULT_SESSION_ID;
    const snapshot = this.buildSnapshot(params);
    const existing = this.sessions.get(targetSessionId);
    if (existing) {
      existing.snapshot = snapshot;
      existing.lastAccessSeq = this.nextAccessSeq();
    } else {
      this.sessions.set(targetSessionId, {
        snapshot,
        lastAccessSeq: this.nextAccessSeq(),
      });
      this.evictIfNeeded();
    }
    return snapshot;
  }

  // info 释放指定会话的快照（会话结束时调用）
  disposeSnapshot(sessionId: string): void {
    this.sessions.delete(sessionId || DEFAULT_SESSION_ID);
  }

  // info 获取当前缓存的会话数量
  size(): number {
    return this.sessions.size;
  }

  // info 重置所有会话快照（用于测试或全局清理）
  reset(): void {
    this.sessions.clear();
    this.globalVersion = 0;
    this.accessCounter = 0;
  }

  // info ============ 运行时热更新 API ============
  // info 对齐参考实现 ClaudeAgentToolPolicySnapshot 的 update/setPermissionMode/isDisabled/resolve
  // info 支持在不中断会话的情况下热应用策略变更（Agent 编辑后无需重连）

  // info 运行时切换权限模式（不重建快照，仅更新 permissionMode 字段）
  // info 对齐参考实现 ClaudeAgentToolPolicySnapshot.setPermissionMode
  // info 仅当会话快照已存在时生效，不存在时静默忽略（调用方应先 ensureSnapshot）
  setPermissionMode(sessionId: string, permissionMode: string): void {
    const targetSessionId = sessionId || DEFAULT_SESSION_ID;
    const existing = this.sessions.get(targetSessionId);
    if (!existing) {
      return;
    }
    // info 就地更新 permissionMode，保留 rules/disabledTools，递增版本号
    existing.snapshot = {
      ...existing.snapshot,
      permissionMode,
      version: ++this.globalVersion,
      createdAt: Date.now(),
    };
    existing.lastAccessSeq = this.nextAccessSeq();
  }

  // info 运行时更新策略（语义别名，对齐参考实现 ClaudeAgentToolPolicySnapshot.update）
  // info 等价于 updateSnapshot，提供与参考实现一致的 API 命名
  update(
    sessionId: string,
    params: {
      permissionMode: string;
      rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
    },
  ): ToolPolicySnapshot {
    return this.updateSnapshot(sessionId, params);
  }

  // info 检查指定会话中工具是否被禁用（动态查询最新 snapshot）
  // info 对齐参考实现 ClaudeAgentToolPolicySnapshot.isDisabled
  isDisabled(sessionId: string, toolName: string): boolean {
    const snapshot = this.getSnapshot(sessionId);
    if (!snapshot?.disabledTools) {
      return false;
    }
    return snapshot.disabledTools.includes(toolName);
  }

  // info 解析指定会话中工具的当前权限状态（动态查询最新 snapshot）
  // info 对齐参考实现 ClaudeAgentToolPolicySnapshot.resolve
  // info 返回工具的禁用状态和当前权限模式，供 hooks 和外部调用查询
  resolve(
    sessionId: string,
    toolName: string,
  ): { disabled: boolean; permissionMode: string } | null {
    const snapshot = this.getSnapshot(sessionId);
    if (!snapshot) {
      return null;
    }
    return {
      disabled: snapshot.disabledTools?.includes(toolName) ?? false,
      permissionMode: snapshot.permissionMode,
    };
  }

  // info ============ 向后兼容的旧 API ============
  // info 这些方法操作默认会话，保留旧调用点可用

  // info 获取默认会话的当前快照
  getDefaultSnapshot(): ToolPolicySnapshot | null {
    return this.getSnapshot(DEFAULT_SESSION_ID);
  }

  // info 为默认会话创建快照（覆盖原有）
  createSnapshot(
    permissionMode: string,
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
    disabledTools?: string[],
  ): ToolPolicySnapshot {
    return this.updateSnapshot(DEFAULT_SESSION_ID, {
      permissionMode,
      rules,
      disabledTools,
    });
  }

  // info 检测默认会话策略是否已变更
  hasChanged(
    permissionMode: string,
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
    disabledTools?: string[],
  ): boolean {
    const current = this.sessions.get(DEFAULT_SESSION_ID);
    if (!current) {
      return true;
    }
    return this.hasPolicyChanged(current.snapshot, {
      permissionMode,
      rules,
      disabledTools,
    });
  }

  // info ============ 内部辅助方法 ============

  // info 构造新的工具策略快照
  private buildSnapshot(params: {
    permissionMode: string;
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
    disabledTools?: string[];
  }): ToolPolicySnapshot {
    this.globalVersion++;
    return {
      permissionMode: params.permissionMode,
      rules: params.rules,
      disabledTools: params.disabledTools,
      version: this.globalVersion,
      createdAt: Date.now(),
    };
  }

  // info 检测给定快照与目标参数是否一致
  private hasPolicyChanged(
    snapshot: ToolPolicySnapshot,
    params: {
      permissionMode: string;
      rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
      disabledTools?: string[];
    },
  ): boolean {
    if (snapshot.permissionMode !== params.permissionMode) {
      return true;
    }
    // info 比较规则列表长度（深度比较留待上层处理）
    const oldRules = snapshot.rules ?? [];
    const newRules = params.rules ?? [];
    if (oldRules.length !== newRules.length) {
      return true;
    }
    // info 比较禁用工具列表
    const oldDisabled = snapshot.disabledTools ?? [];
    const newDisabled = params.disabledTools ?? [];
    if (oldDisabled.length !== newDisabled.length) {
      return true;
    }
    return false;
  }

  // info 超过最大会话数时淘汰最久未访问的会话
  private evictIfNeeded(): void {
    if (this.sessions.size <= this.maxSessions) {
      return;
    }
    // info 找出 lastAccessSeq 最小的会话（即最久未访问）
    let oldestSessionId: string | null = null;
    let oldestSeq = Infinity;
    for (const [id, state] of this.sessions) {
      if (state.lastAccessSeq < oldestSeq) {
        oldestSeq = state.lastAccessSeq;
        oldestSessionId = id;
      }
    }
    if (oldestSessionId !== null) {
      this.sessions.delete(oldestSessionId);
      logger.info('[agentTools] LRU 淘汰会话快照', { sessionId: oldestSessionId });
    }
  }
}

// info 全局工具策略快照管理器实例
export const toolPolicySnapshotManager = new ToolPolicySnapshotManager();

// info 会话级 API 别名（对外暴露的语义化命名）
// info ensureToolPolicySnapshot: 获取或创建会话快照（策略未变时返回原快照）
export const ensureToolPolicySnapshot = (
  sessionId: string,
  params: {
    permissionMode: string;
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
    disabledTools?: string[];
  },
): ToolPolicySnapshot =>
  toolPolicySnapshotManager.ensureSnapshot(sessionId, params);

// info updateToolPolicySnapshot: 强制更新会话快照（用于运行时热更新）
export const updateToolPolicySnapshot = (
  sessionId: string,
  params: {
    permissionMode: string;
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
    disabledTools?: string[];
  },
): ToolPolicySnapshot =>
  toolPolicySnapshotManager.updateSnapshot(sessionId, params);

// info disposeToolPolicySnapshot: 释放会话快照
export const disposeToolPolicySnapshot = (sessionId: string): void => {
  toolPolicySnapshotManager.disposeSnapshot(sessionId);
};

// info getToolPolicySnapshot: 获取会话快照（不存在时返回 null）
export const getToolPolicySnapshot = (
  sessionId: string,
): ToolPolicySnapshot | null => toolPolicySnapshotManager.getSnapshot(sessionId);

// info setToolPolicyPermissionMode: 运行时切换权限模式（热更新，不重建快照）
// info 对齐参考实现 ClaudeAgentToolPolicySnapshot.setPermissionMode
export const setToolPolicyPermissionMode = (
  sessionId: string,
  permissionMode: string,
): void => {
  toolPolicySnapshotManager.setPermissionMode(sessionId, permissionMode);
};

// info updateToolPolicy: 运行时更新策略（热更新，对齐参考实现 update(agent)）
// info 语义别名，等价于 updateToolPolicySnapshot，提供与参考实现一致的命名
export const updateToolPolicy = (
  sessionId: string,
  params: {
    permissionMode: string;
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
    disabledTools?: string[];
  },
): ToolPolicySnapshot => toolPolicySnapshotManager.update(sessionId, params);

// info isToolDisabled: 检查指定会话中工具是否被禁用（动态查询最新 snapshot）
export const isToolDisabled = (
  sessionId: string,
  toolName: string,
): boolean => toolPolicySnapshotManager.isDisabled(sessionId, toolName);

// info resolveToolPolicy: 解析指定会话中工具的当前权限状态（动态查询最新 snapshot）
export const resolveToolPolicy = (
  sessionId: string,
  toolName: string,
): { disabled: boolean; permissionMode: string } | null =>
  toolPolicySnapshotManager.resolve(sessionId, toolName);

// info 构建 Claude Agent SDK 可用的工具定义列表
export function listAgentToolDefinitions(): SdkToolDefinition[] {
  const registry = getToolRegistry()
  const entries = registry.getAll()
  return entries.map((entry) => ({
    name: entry.name,
    description: entry.description,
    inputSchema: entry.tool?.parameters || {},
  }))
}

// info 构建工具策略快照（从 agent 配置）
// info 使用快照管理器管理策略版本，支持运行时热更新检测
export function buildToolPolicy(
  permissionMode: string,
  agentRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
): ToolPolicySnapshot {
  return toolPolicySnapshotManager.createSnapshot(permissionMode, agentRules);
}

// info SDK CanUseTool 回调的 options 参数类型（简化版，仅包含审批所需字段）
// info 完整类型见 @anthropic-ai/claude-agent-sdk 的 CanUseTool 定义
interface CanUseToolOptions {
  // info 中止信号
  signal?: AbortSignal;
  // info 工具调用唯一标识
  toolUseID?: string;
  // info 请求 ID
  requestId?: string;
}

// info 创建 canUseTool 回调（Claude Agent SDK 权限控制）
// info policy.resolve 返回 auto 时自动通过，prompt 时注册审批等待用户决策
// info 回调签名匹配 SDK CanUseTool: (toolName, input, options) => Promise<PermissionResult>
// info options.sessionId 通过闭包绑定，因为 SDK 签名不包含 sessionId 字段
export function createCanUseToolCallback(
  policy: CoreToolPolicySnapshot,
  toolApprovalRegistry: ToolApprovalRegistry,
  options?: { sessionId?: string },
): (
  toolName: string,
  input: Record<string, unknown>,
  opts?: CanUseToolOptions,
) => Promise<PermissionResult | null> {
  // info 通过闭包绑定 sessionId，SDK CanUseTool 签名不含 sessionId
  const sessionId = options?.sessionId ?? '';

  return async (
    toolName: string,
    input: Record<string, unknown>,
    opts?: CanUseToolOptions,
  ): Promise<PermissionResult | null> => {
    const access = policy.resolve(toolName, input);

    // info 自动通过的工具直接放行
    if (access.approval === 'auto') {
      return { behavior: 'allow' };
    }

    // info 需要审批时，注册到 ToolApprovalRegistry 等待用户确认
    return new Promise<PermissionResult>((resolve) => {
      const approvalId = `approval_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      toolApprovalRegistry.register({
        approvalId,
        sessionId,
        toolCallId: opts?.toolUseID ?? '',
        toolName,
        originalInput: input,
        resolve,
        signal: opts?.signal,
      });
    });
  };
}

// info ============ PreToolUse Hooks 实现 ============

// info 禁用工具检测集合（可由 Agent 配置扩展）
const DEFAULT_DISABLED_TOOLS = new Set<string>([])

// info 文件操作工具集合（需要路径越界检测）
const FILE_PATH_TOOLS = new Set([
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'Read',
  'Glob',
  'Grep',
])

// info 从工具输入中提取文件路径
function extractFilePath(toolName: string, input: Record<string, unknown>): string | undefined {
  // info 不同工具的文件路径字段名映射
  const pathFieldMap: Record<string, string> = {
    Edit: 'file_path',
    MultiEdit: 'file_path',
    Write: 'file_path',
    NotebookEdit: 'notebook_path',
    Read: 'file_path',
    Glob: 'path',
    Grep: 'path',
  }

  const fieldName = pathFieldMap[toolName]
  if (!fieldName) {
    return undefined
  }

  const value = input[fieldName]
  if (typeof value === 'string') {
    return value
  }

  return undefined
}

// info 检测全局依赖安装命令（npm install -g / pip install --user / uv tool install 等）
function isGlobalDependencyInstall(command: string): boolean {
  const patterns = [
    /\bnpm\s+install\s+.*-g\b/,
    /\bnpm\s+install\s+.*--global\b/,
    /\bnpm\s+i\s+.*-g\b/,
    /\bpip\s+install\s+.*--user\b/,
    /\bpip\s+install\s+.*-g\b/,
    /\bpipx\s+install\b/,
    /\buv\s+tool\s+install\b/,
    /\byarn\s+global\s+add\b/,
    /\bpnpm\s+add\s+.*-g\b/,
    /\bpnpm\s+install\s+.*-g\b/,
  ]

  return patterns.some((pattern) => pattern.test(command))
}

// info Hook 1: 禁用工具检测
// info 强制拒绝被标记为禁用的工具，覆盖所有权限模式（含 bypassPermissions）
// info H1 修复：接收解析器函数而非固定 Set，每次调用动态查询最新禁用集合
// info 这样 PreToolUse hooks 不再闭包捕获构建时的旧值，策略热更新可立即生效
function disabledToolHook(
  disabledToolsResolver: () => Set<string>,
): PreToolUseHook {
  return ({ toolName }) => {
    // info 每次调用动态解析最新禁用集合，确保运行时热更新立即反映到 hooks 行为
    if (disabledToolsResolver().has(toolName)) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `工具 ${toolName} 已被禁用`,
        },
      }
    }
    return undefined
  }
}

// info Hook 2: 工作区路径越界检测
// info 文件操作工具的路径必须在当前工作目录内，防止越界访问
// info 越界时不直接拒绝，而是转为人工审批（ask），让用户决定是否放行
// info 这样在 acceptEdits / bypassPermissions 等自动放行模式下仍可强制审批路径逃逸
function workspacePathHook(cwd: string): PreToolUseHook {
  return ({ toolName, toolInput }) => {
    if (!FILE_PATH_TOOLS.has(toolName)) {
      return undefined
    }

    const filePath = extractFilePath(toolName, toolInput)
    // info Glob/Grep 允许省略 path 字段（从 cwd 搜索），不视为越界
    if (!filePath || !filePath.trim()) {
      return undefined
    }

    // info 解析为绝对路径进行比较
    const absolutePath = resolve(cwd, filePath)
    const relativePath = relative(cwd, absolutePath)

    // info 路径以 ../ 开头表示在工作区外（相对路径逃逸）
    // info 跨盘符时 relative 返回绝对路径（如 Windows D: → C:），也视为越界
    if (relativePath.startsWith('..') || pathIsAbsolute(relativePath)) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'ask',
          permissionDecisionReason: `${toolName} 请求访问工作目录外的路径（${cwd}）: ${filePath}`,
        },
      }
    }

    return undefined
  }
}

// info Hook 3: 全局依赖安装拦截
// info 阻止 Bash 工具执行全局安装命令（-g / --user / pipx 等）
function dependencyIsolationHook(): PreToolUseHook {
  return ({ toolName, toolInput }) => {
    if (toolName !== 'Bash' && toolName !== 'executeCommand') {
      return undefined
    }

    const command = (toolInput.command as string) || (toolInput.cmd as string) || ''
    if (!command) {
      return undefined
    }

    if (isGlobalDependencyInstall(command)) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: '禁止全局依赖安装，请使用项目级依赖',
        },
      }
    }

    return undefined
  }
}

// info Hook 4: Steer 消息注入
// info 检查当前会话是否有挂起的 steer 消息
// info 如果有，将所有挂起消息合并为 steer reminder 注入到工具调用的上下文中
// info 让模型在继续使用工具的同时感知到用户的新输入，而不中止当前轮次
function steerHook(sessionId?: string): PreToolUseHook {
  return ({ toolName }) => {
    if (!sessionId) {
      return undefined
    }

    const holder = getSteerHolder(sessionId)
    if (holder.pending.length === 0) {
      return undefined
    }

    // info 取出所有挂起的 steer 消息（splice(0) 清空队列）
    const taken = holder.pending.splice(0)

    // info 提取并合并所有消息文本
    const text = taken
      .map((item) => item.message)
      .filter((msg) => typeof msg === 'string' && msg.trim())
      .join('\n\n')

    // info 若没有有效文本，将消息放回队列避免丢失
    if (!text.trim()) {
      holder.pending.unshift(...taken)
      return undefined
    }

    logger.info('[agentTools] steerHook 注入 steer 消息', {
      sessionId,
      toolName,
      count: taken.length,
      textLength: text.length,
    })

    // info 触发注入回调（通知连接层 arm steer-boundary 事件）
    // info N19: 一次性传入本次注入的全部消息数组（对齐参考实现契约）
    if (holder.onInjected) {
      holder.onInjected(taken)
    }

    // info 通过 additionalContext 注入包装后的 steer reminder
    return {
      continue: true,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: wrapSteerReminder(text),
      },
    }
  }
}

// info 交互式工具列表（需要用户交互的工具）
const INTERACTIVE_TOOLS = new Set([
  'Bash',
  'executeCommand',
  'VSCode',
  'openFile',
  'askUser',
  'confirm',
])

// info ============ P2-5: Headless 模式动态判断 ============
// info 会话级 headless 状态注册表
// info 支持同一会话在交互/headless 间动态切换(对齐参考实现 isCurrentTurnHeadless)
// info warm-pooled 连接复用时,每次工具调用按当前 turn 的状态判定
const sessionHeadlessRegistry = new Map<string, boolean>();

// info 设置指定会话的 headless 状态
// info sessionId 为空时静默忽略(向后兼容无 sessionId 的调用)
export function setSessionHeadless(sessionId: string, headless: boolean): void {
  const targetSessionId = sessionId?.trim();
  if (!targetSessionId) return;
  sessionHeadlessRegistry.set(targetSessionId, headless);
}

// info 清除指定会话的 headless 状态(会话结束时调用)
export function clearSessionHeadless(sessionId: string): void {
  const targetSessionId = sessionId?.trim();
  if (!targetSessionId) return;
  sessionHeadlessRegistry.delete(targetSessionId);
}

// info 动态判断指定会话当前 turn 是否为 headless 模式
// info 对齐参考实现:application.get('AgentSessionRuntimeService').isCurrentTurnHeadless(session.id)
// info sessionId 为空或未注册时返回 false(默认非 headless,允许交互式工具)
export function isCurrentTurnHeadless(sessionId?: string): boolean {
  if (!sessionId || !sessionId.trim()) return false;
  return sessionHeadlessRegistry.get(sessionId.trim()) ?? false;
}

// info 获取注册表大小(仅用于测试)
export function sessionHeadlessRegistrySize(): number {
  return sessionHeadlessRegistry.size;
}

// info 重置注册表(仅用于测试隔离)
export function resetSessionHeadlessRegistry(): void {
  sessionHeadlessRegistry.clear();
}

// info Hook 5: headless 模式交互式工具拦截
// info P2-5: 支持动态判断 - 传入 sessionId 时每次调用查询最新 headless 状态
// info 不传 sessionId 时使用静态 headless 标志(向后兼容)
function headlessInteractiveToolHook(options?: {
  sessionId?: string;
  staticHeadless?: boolean;
}): PreToolUseHook {
  const { sessionId, staticHeadless } = options ?? {};
  return ({ toolName }) => {
    // info 动态判断:有 sessionId 时查询当前 turn 的 headless 状态
    // info 静态判断:无 sessionId 时使用构建时的 staticHeadless 标志
    const isHeadless = sessionId
      ? isCurrentTurnHeadless(sessionId)
      : (staticHeadless ?? false);

    if (isHeadless && INTERACTIVE_TOOLS.has(toolName)) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `headless 模式下禁止执行交互式工具 ${toolName}`,
        },
      }
    }
    return undefined
  }
}

// info 配置变更工具列表（会修改运行配置的工具）
const CONFIG_MUTATION_TOOLS = new Set([
  'EditConfig',
  'SetEnv',
  'ChangeModel',
  'ModifyPermissions',
])

// info Hook 6: headless 模式配置变更拦截
// info P2-5: 支持动态判断 - 传入 sessionId 时每次调用查询最新 headless 状态
// info 不传 sessionId 时使用静态 headless 标志(向后兼容)
function headlessConfigMutationHook(options?: {
  sessionId?: string;
  staticHeadless?: boolean;
}): PreToolUseHook {
  const { sessionId, staticHeadless } = options ?? {};
  return ({ toolName }) => {
    // info 动态判断:有 sessionId 时查询当前 turn 的 headless 状态
    // info 静态判断:无 sessionId 时使用构建时的 staticHeadless 标志
    const isHeadless = sessionId
      ? isCurrentTurnHeadless(sessionId)
      : (staticHeadless ?? false);

    if (isHeadless && CONFIG_MUTATION_TOOLS.has(toolName)) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `headless 模式下禁止执行配置变更工具 ${toolName}`,
        },
      }
    }
    return undefined
  }
}

// info RTK 命令重写规则
// info 定义 Bash 命令的重写规则（按命令前缀匹配）
// info 用于将外部命令转换为本运行时可识别的等价命令
type CommandRewriteRule = {
  // info 匹配命令的正则或子串
  match: RegExp
  // info 重写函数：返回新的命令字符串，返回 undefined 表示不重写
  rewrite: (command: string) => string | undefined
}

// info 命令重写规则表（当前为框架性示例，可在后续按需扩展）
const RTK_COMMAND_REWRITE_RULES: CommandRewriteRule[] = [
  // info 示例：将 `python` 命令前缀替换为 `python3`（避免 Python 2 误用）
  {
    match: /^python\s+(?!3\b)/,
    rewrite: (cmd) => cmd.replace(/^python\s+/, 'python3 '),
  },
]

// info 应用命令重写规则，返回重写后的命令或 undefined
function applyRtkRewrite(command: string): string | undefined {
  for (const rule of RTK_COMMAND_REWRITE_RULES) {
    if (rule.match.test(command)) {
      const rewritten = rule.rewrite(command)
      if (rewritten && rewritten !== command) {
        return rewritten
      }
    }
  }
  return undefined
}

// info Hook 7: RTK Bash 命令重写
// info 对 Bash 工具的 command 字段做环境特定转换
// info 重写后通过 updatedInput 字段返回，SDK 会以新输入继续执行（保留命令语义）
// info 注意：此 hook 不做安全拦截（由 dependencyIsolationHook 负责），仅做命令规范化
function rtkRewriteHook(): PreToolUseHook {
  return ({ toolName, toolInput }) => {
    if (toolName !== 'Bash' && toolName !== 'executeCommand') {
      return undefined
    }

    const command = (toolInput.command as string) || (toolInput.cmd as string)
    if (typeof command !== 'string' || !command.trim()) {
      return undefined
    }

    const rewritten = applyRtkRewrite(command)
    if (!rewritten) {
      return undefined
    }

    logger.info('[agentTools] rtkRewriteHook 重写 Bash 命令', {
      toolName,
      before: command,
      after: rewritten,
    })

    // info 通过 updatedInput 返回重写后的完整工具输入
    const commandField = 'command' in toolInput ? 'command' : 'cmd'
    return {
      continue: true,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        updatedInput: { ...toolInput, [commandField]: rewritten },
      },
    }
  }
}

// info 构建 PreToolUse hooks 链
// info 返回 SDK Options.hooks 格式的 PreToolUse 数组
// info 执行顺序: disabledTool -> workspacePath -> dependencyIsolation -> steer -> headless -> rtkRewrite
// info H1 修复：传入 sessionId 时 disabledToolHook 动态查询 snapshot 最新状态
// info Agent 编辑后（disabledTools/permissionMode）无需重连会话即可热生效
export function buildPreToolUseHooks(
  permissionMode: string,
  options?: {
    cwd?: string
    disabledTools?: string[]
    sessionId?: string
    isHeadless?: boolean
  },
): { PreToolUse: PreToolUseHook[] } {
  const cwd = options?.cwd ?? process.cwd()
  // info 构建时的静态禁用集合（动态模式无 snapshot 时回退使用，保证向后兼容）
  const staticDisabledTools = new Set([
    ...DEFAULT_DISABLED_TOOLS,
    ...(options?.disabledTools ?? []),
  ])
  const isHeadless = options?.isHeadless ?? false
  const sessionId = options?.sessionId

  // info 构造禁用集合解析器（H1 核心修复）
  // info 有 sessionId 时动态查询 snapshot 的最新 disabledTools，支持运行时热更新
  // info PreToolUse hooks 不再闭包捕获构建时的旧值，而是每次调用查询 snapshot 最新状态
  // info snapshot 不存在或无 sessionId 时回退到静态集合（向后兼容现有调用）
  const resolveDisabledTools = (): Set<string> => {
    if (sessionId) {
      const snapshot = toolPolicySnapshotManager.getSnapshot(sessionId)
      if (snapshot?.disabledTools) {
        // info 合并默认禁用集合与 snapshot 的最新禁用列表
        return new Set([...DEFAULT_DISABLED_TOOLS, ...snapshot.disabledTools])
      }
    }
    return staticDisabledTools
  }

  const hooks: PreToolUseHook[] = []

  // info Hook 1: 禁用工具检测（所有权限模式都执行）
  // info 传入解析器函数，动态查询最新禁用集合，支持运行时热更新
  hooks.push(disabledToolHook(resolveDisabledTools))

  // info Hook 2: 工作区路径越界检测（所有权限模式都执行）
  hooks.push(workspacePathHook(cwd))

  // info Hook 3: 全局依赖安装拦截（所有权限模式都执行）
  hooks.push(dependencyIsolationHook())

  // info Hook 4: Steer 消息注入（仅在 Plan 模式下启用）
  if (options?.sessionId) {
    hooks.push(steerHook(options.sessionId))
  }

  // info Hook 5: headless 模式交互式工具拦截
  // info P2-5: 动态判断模式 - isHeadless=true 且有 sessionId 时,hook 内部每次调用查询当前 turn 状态
  // info 静态模式 - isHeadless=true 但无 sessionId 时,使用构建时标志(向后兼容)
  // info 非 headless - isHeadless 未设置时不注册 headless hooks
  if (isHeadless && sessionId) {
    // info 动态模式:支持同一会话在交互/headless 间切换,无需重建 hooks
    hooks.push(headlessInteractiveToolHook({ sessionId }))
  } else if (isHeadless) {
    // info 静态模式:使用构建时的 isHeadless 标志
    hooks.push(headlessInteractiveToolHook({ staticHeadless: true }))
  }

  // info Hook 6: headless 模式配置变更拦截
  // info P2-5: 与 Hook 5 相同的动态/静态分支逻辑
  if (isHeadless && sessionId) {
    hooks.push(headlessConfigMutationHook({ sessionId }))
  } else if (isHeadless) {
    hooks.push(headlessConfigMutationHook({ staticHeadless: true }))
  }

  // info Hook 7: RTK 工具输入重写（所有权限模式都执行）
  hooks.push(rtkRewriteHook())

  return { PreToolUse: hooks }
}

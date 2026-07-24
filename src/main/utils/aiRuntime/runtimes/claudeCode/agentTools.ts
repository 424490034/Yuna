// info Claude Agent SDK 工具权限桥接
// info 实现 canUseTool 回调、PreToolUse hooks 和工具定义映射
// info 适配 SDK 的工具权限控制接口

import { resolve, relative } from 'path'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { ToolPolicySnapshot as CoreToolPolicySnapshot } from '../../core/tools/ToolPolicySnapshot'
import { getToolRegistry } from '../../core/tools'
import { getSteerHolder, type PreToolUseHook } from './types'
import type { ToolPolicySnapshot } from './types'
import { createSteerContextMessage } from './steerReminder'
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

// info 工具策略快照管理器
// info 管理运行时工具策略的快照，支持热更新和变更检测
// info 单例模式，全局唯一实例
class ToolPolicySnapshotManager {
  private currentSnapshot: ToolPolicySnapshot | null = null;
  private version = 0;

  // info 获取当前快照
  getSnapshot(): ToolPolicySnapshot | null {
    return this.currentSnapshot;
  }

  // info 创建新快照
  createSnapshot(
    permissionMode: string,
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
    disabledTools?: string[],
  ): ToolPolicySnapshot {
    this.version++;
    this.currentSnapshot = {
      permissionMode,
      rules,
      disabledTools,
      version: this.version,
      createdAt: Date.now(),
    };
    return this.currentSnapshot;
  }

  // info 检测策略是否已变更
  hasChanged(
    permissionMode: string,
    rules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
    disabledTools?: string[],
  ): boolean {
    if (!this.currentSnapshot) {
      return true;
    }
    if (this.currentSnapshot.permissionMode !== permissionMode) {
      return true;
    }
    // info 比较规则列表长度
    const oldRules = this.currentSnapshot.rules ?? [];
    const newRules = rules ?? [];
    if (oldRules.length !== newRules.length) {
      return true;
    }
    // info 比较禁用工具列表
    const oldDisabled = this.currentSnapshot.disabledTools ?? [];
    const newDisabled = disabledTools ?? [];
    if (oldDisabled.length !== newDisabled.length) {
      return true;
    }
    return false;
  }

  // info 重置快照（用于测试或清理）
  reset(): void {
    this.currentSnapshot = null;
    this.version = 0;
  }
}

// info 全局工具策略快照管理器实例
export const toolPolicySnapshotManager = new ToolPolicySnapshotManager();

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

// info 创建 canUseTool 回调（Claude Agent SDK 权限控制）
// info policy.resolve 返回 auto 时自动通过，prompt 时注册审批等待用户决策
export function createCanUseToolCallback(
  policy: CoreToolPolicySnapshot,
  toolApprovalRegistry: ToolApprovalRegistry,
): (toolUse: Record<string, unknown>) => Promise<PermissionResult> {
  return async (toolUse: Record<string, unknown>) => {
    const toolName = toolUse.name as string
    const access = policy.resolve(toolName, toolUse.input as Record<string, unknown>)

    // info 自动通过的工具直接放行
    if (access.approval === 'auto') {
      return { behavior: 'allow' }
    }

    // info 需要审批时，注册到 ToolApprovalRegistry 等待用户确认
    return new Promise<PermissionResult>((resolve) => {
      const approvalId = `approval_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      toolApprovalRegistry.register({
        approvalId,
        sessionId: (toolUse.sessionId as string) || '',
        toolCallId: (toolUse.id as string) || '',
        toolName,
        originalInput: toolUse.input as Record<string, unknown>,
        resolve,
      })
    })
  }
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
function disabledToolHook(
  disabledTools: Set<string>,
): PreToolUseHook {
  return ({ toolName }) => {
    if (disabledTools.has(toolName)) {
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
function workspacePathHook(cwd: string): PreToolUseHook {
  return ({ toolName, toolInput }) => {
    if (!FILE_PATH_TOOLS.has(toolName)) {
      return undefined
    }

    const filePath = extractFilePath(toolName, toolInput)
    if (!filePath) {
      return undefined
    }

    // info 解析为绝对路径进行比较
    const absolutePath = resolve(cwd, filePath)
    const relativePath = relative(cwd, absolutePath)

    // info 路径以 ../ 开头表示在工作区外
    if (relativePath.startsWith('..')) {
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `路径越界: ${filePath} 不在工作目录 ${cwd} 内`,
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
// info 如果有，将 steer reminder 注入到工具调用的上下文中
// info 让模型在继续使用工具的同时感知到用户的新输入
function steerHook(sessionId?: string): PreToolUseHook {
  return ({ toolName }) => {
    if (!sessionId) {
      return undefined
    }

    const holder = getSteerHolder(sessionId)
    if (holder.pending.length === 0) {
      return undefined
    }

    // info 取出最早挂起的 steer 消息
    const nextSteer = holder.pending.shift()
    if (!nextSteer) {
      return undefined
    }

    logger.info('[agentTools] steerHook 注入 steer 消息', {
      sessionId,
      toolName,
      messageLength: nextSteer.message.length,
    })

    // info 触发注入回调
    if (holder.onInjected) {
      holder.onInjected(nextSteer)
    }

    return {
      continue: true,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        additionalContext: createSteerContextMessage(toolName, nextSteer.message),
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

// info Hook 5: headless 模式交互式工具拦截
// info 在 headless 模式下禁止执行需要用户交互的工具
function headlessInteractiveToolHook(): PreToolUseHook {
  return ({ toolName }) => {
    if (INTERACTIVE_TOOLS.has(toolName)) {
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
// info 在 headless 模式下禁止执行会修改运行配置的工具
function headlessConfigMutationHook(): PreToolUseHook {
  return ({ toolName }) => {
    if (CONFIG_MUTATION_TOOLS.has(toolName)) {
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

// info RTK 工具输入重写规则
// info 定义需要重写输入的工具和对应的重写函数
const RTK_REWRITE_RULES: Record<string, (input: Record<string, unknown>) => Record<string, unknown>> = {
  // info 示例：Read 工具需要将 file_path 格式化为绝对路径
  Read: (input) => {
    if (typeof input.file_path === 'string' && !input.file_path.startsWith('/')) {
      return { ...input, file_path: resolve(process.cwd(), input.file_path) }
    }
    return input
  },
  // info 示例：Edit 工具需要规范化 file_path
  Edit: (input) => {
    if (typeof input.file_path === 'string' && !input.file_path.startsWith('/')) {
      return { ...input, file_path: resolve(process.cwd(), input.file_path) }
    }
    return input
  },
}

// info Hook 7: RTK 工具输入重写
// info 根据预定义规则重写工具输入
// info 用于兼容不同运行时之间的工具输入格式差异
function rtkRewriteHook(): PreToolUseHook {
  return ({ toolName, toolInput }) => {
    const rewriteFn = RTK_REWRITE_RULES[toolName]
    if (!rewriteFn) {
      return undefined
    }

    const rewritten = rewriteFn(toolInput)

    // info 如果输入被重写，返回新的输入
    if (JSON.stringify(rewritten) !== JSON.stringify(toolInput)) {
      logger.info('[agentTools] rtkRewriteHook 重写工具输入', {
        toolName,
        before: toolInput,
        after: rewritten,
      })
      return {
        continue: true,
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          additionalContext: `工具输入已自动规范化: ${JSON.stringify(rewritten)}`,
        },
      }
    }

    return undefined
  }
}

// info 构建 PreToolUse hooks 链
// info 返回 SDK Options.hooks 格式的 PreToolUse 数组
// info 执行顺序: disabledTool → workspacePath → dependencyIsolation → steer → headless → rtkRewrite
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
  const disabledTools = new Set([
    ...DEFAULT_DISABLED_TOOLS,
    ...(options?.disabledTools ?? []),
  ])
  const isHeadless = options?.isHeadless ?? false

  const hooks: PreToolUseHook[] = []

  // info Hook 1: 禁用工具检测（所有权限模式都执行）
  hooks.push(disabledToolHook(disabledTools))

  // info Hook 2: 工作区路径越界检测（所有权限模式都执行）
  hooks.push(workspacePathHook(cwd))

  // info Hook 3: 全局依赖安装拦截（所有权限模式都执行）
  hooks.push(dependencyIsolationHook())

  // info Hook 4: Steer 消息注入（仅在 Plan 模式下启用）
  if (options?.sessionId) {
    hooks.push(steerHook(options.sessionId))
  }

  // info Hook 5: headless 模式交互式工具拦截
  if (isHeadless) {
    hooks.push(headlessInteractiveToolHook())
  }

  // info Hook 6: headless 模式配置变更拦截
  if (isHeadless) {
    hooks.push(headlessConfigMutationHook())
  }

  // info Hook 7: RTK 工具输入重写（所有权限模式都执行）
  hooks.push(rtkRewriteHook())

  return { PreToolUse: hooks }
}

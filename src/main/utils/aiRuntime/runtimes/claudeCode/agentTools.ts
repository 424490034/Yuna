// info Claude Agent SDK 工具权限桥接
// info 实现 canUseTool 回调、PreToolUse hooks 和工具定义映射
// info 适配 SDK 的工具权限控制接口

import { resolve, relative } from 'path'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import type { ToolPolicyRule } from '../../../ai/tools/_shared/approvalTypes'
import { ToolPolicySnapshot } from '../../core/tools/ToolPolicySnapshot'
import { getToolRegistry } from '../../core/tools'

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

// info PreToolUse hook 返回值（控制工具是否继续执行）
interface PreToolUseHookResult {
  continue?: boolean
  hookSpecificOutput?: {
    hookEventName: string
    permissionDecision?: 'allow' | 'deny' | 'ask'
    permissionDecisionReason?: string
    additionalContext?: string
  }
}

// info PreToolUse hook 函数签名
export type PreToolUseHook = (
  payload: {
    toolName: string
    toolInput: Record<string, unknown>
  },
) => Promise<PreToolUseHookResult | undefined> | PreToolUseHookResult | undefined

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
// info permissionMode 决定默认策略，agentRules 提供细粒度覆盖
export function buildToolPolicy(
  permissionMode: string,
  agentRules?: ToolPolicyRule[],
): ToolPolicySnapshot {
  // info 使用 agent 配置的自定义规则，未提供时使用空数组
  const rules: ToolPolicyRule[] = agentRules ?? []
  return new ToolPolicySnapshot(rules, permissionMode as never)
}

// info 创建 canUseTool 回调（Claude Agent SDK 权限控制）
// info policy.resolve 返回 auto 时自动通过，prompt 时注册审批等待用户决策
export function createCanUseToolCallback(
  policy: ToolPolicySnapshot,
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

// info 构建 PreToolUse hooks 链
// info 返回 SDK Options.hooks 格式的 PreToolUse 数组
// info 执行顺序: disabledTool → workspacePath → dependencyIsolation
export function buildPreToolUseHooks(
  permissionMode: string,
  options?: {
    cwd?: string
    disabledTools?: string[]
  },
): { PreToolUse: PreToolUseHook[] } {
  const cwd = options?.cwd ?? process.cwd()
  const disabledTools = new Set([
    ...DEFAULT_DISABLED_TOOLS,
    ...(options?.disabledTools ?? []),
  ])

  const hooks: PreToolUseHook[] = []

  // info Hook 1: 禁用工具检测（所有权限模式都执行）
  hooks.push(disabledToolHook(disabledTools))

  // info Hook 2: 工作区路径越界检测（所有权限模式都执行）
  hooks.push(workspacePathHook(cwd))

  // info Hook 3: 全局依赖安装拦截（所有权限模式都执行）
  hooks.push(dependencyIsolationHook())

  return { PreToolUse: hooks }
}

import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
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
  }): void
}

// info 本地 ToolDefinition 类型（适配 Claude Agent SDK 工具定义）
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ToolDefinition = any

// info 构建 Claude Agent SDK 可用的工具定义列表
export function listAgentToolDefinitions(): ToolDefinition[] {
  const registry = getToolRegistry()
  const entries = registry.getAll()
  return entries.map((entry) => ({
    name: entry.name,
    description: entry.description,
    inputSchema: entry.tool?.parameters || {},
  }))
}

// info 构建工具策略快照（从 agent 配置）
export function buildToolPolicy(permissionMode: string): ToolPolicySnapshot {
  const rules: never[] = []
  // info 可以由 agent 配置的自定义规则
  return new ToolPolicySnapshot(rules, permissionMode as never)
}

// info 创建 canUseTool 回调（Claude Agent SDK 权限控制）
export function createCanUseToolCallback(
  policy: ToolPolicySnapshot,
  toolApprovalRegistry: ToolApprovalRegistry,
): (toolUse: Record<string, unknown>) => Promise<PermissionResult> {
  return async (toolUse: Record<string, unknown>) => {
    const toolName = toolUse.name as string
    const access = policy.resolve(toolName, toolUse.input as Record<string, unknown>)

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
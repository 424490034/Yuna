// info Claude Code 工具权限模式映射
// info 将权限模式解析为工具级别的 allow/deny/prompt 决策
// info 同时提供 invocation 级别的 Bash 白名单检查和通配符匹配工具

import { normalizeClaudePermissionMode } from './normalizeClaudePermissionMode'

// info 工具决策类型
export type ClaudeToolDecision = 'allow' | 'deny' | 'prompt'

// info 工具策略接口（工具名与决策的组合）
export interface ClaudeToolPolicy {
  // info 工具名
  toolName: string
  // info 决策结果
  decision: ClaudeToolDecision
  // info 决策原因说明
  reason?: string
}

// info 运行时工具描述符接口（与注册表 DescriptorDef 区分，用于运行时上下文）
export interface ClaudeToolDescriptor {
  // info 工具名
  name: string
  // info 是否为 MCP 工具
  isMcp?: boolean
  // info MCP 服务端名（仅 MCP 工具使用）
  serverName?: string
}

// info 安全只读工具集合（default 模式下自动允许）
const DEFAULT_SAFE_TOOLS = new Set<string>([
  'Read',
  'Glob',
  'Grep',
  'WebSearch',
  'ListAllowedTools',
])

// info acceptEdits 模式下自动允许的文件编辑工具集合
const ACCEPT_EDITS_TOOLS = new Set<string>([
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'Read',
  'Glob',
  'Grep',
])

// info acceptEdits 模式下 Bash 的白名单命令集合
const ACCEPT_EDITS_BASH_COMMANDS = new Set<string>([
  'mkdir',
  'touch',
  'mv',
  'cp',
  'ls',
  'cat',
  'echo',
])

// info 从工具输入中提取命令字符串的首个 token
function extractCommandToken(input: Record<string, unknown>): string {
  // info 优先读取 command 字段，其次读取 cmd 字段
  const raw = (input.command as string) || (input.cmd as string) || ''
  if (!raw) {
    return ''
  }
  // info 取首个空白分隔的 token 作为命令名
  const trimmed = raw.trim()
  if (!trimmed) {
    return ''
  }
  const token = trimmed.split(/\s+/, 1)[0]
  return token
}

// info 判断 Bash 调用是否命中 acceptEdits 白名单命令
function isAcceptEditsBashInvocation(input: Record<string, unknown>): boolean {
  const token = extractCommandToken(input)
  return ACCEPT_EDITS_BASH_COMMANDS.has(token)
}

// info 根据权限模式解析工具访问策略列表
// info descriptors 为空时使用内置工具全集推导
export function resolveClaudeToolAccess(
  permissionMode: string,
  descriptors?: ClaudeToolDescriptor[],
  _sourceLevelPrompt?: string,
): ClaudeToolPolicy[] {
  // info 无描述符输入时基于内置安全工具集合推导默认策略
  if (!descriptors || descriptors.length === 0) {
    const fallbackNames = [
      'Bash',
      'Read',
      'Edit',
      'MultiEdit',
      'Write',
      'NotebookEdit',
      'Glob',
      'Grep',
      'WebSearch',
      'WebFetch',
      'Task',
      'ListAllowedTools',
    ]
    return fallbackNames.map((name) => ({
      toolName: name,
      decision: resolveSingleToolAccess(name, permissionMode),
    }))
  }

  // info 遍历描述符列表，逐个推导决策
  return descriptors.map((descriptor) => ({
    toolName: descriptor.name,
    decision: resolveSingleToolAccess(descriptor.name, permissionMode),
  }))
}

// info 根据权限模式解析单个工具的决策
function resolveSingleToolAccess(toolName: string, permissionMode: string): ClaudeToolDecision {
  // info 规范化权限模式，非法值降级为 default
  const mode = normalizeClaudePermissionMode(permissionMode)

  // info auto 模式下所有内置工具自动允许
  if (mode === 'auto') {
    return 'allow'
  }

  // info bypassPermissions 模式下所有工具自动允许
  if (mode === 'bypassPermissions') {
    return 'allow'
  }

  // info acceptEdits 模式下文件编辑工具自动允许，其余需提示
  if (mode === 'acceptEdits') {
    if (ACCEPT_EDITS_TOOLS.has(toolName)) {
      return 'allow'
    }
    // info Bash 在 acceptEdits 模式下走 invocation 级别白名单，此处返回 prompt
    return 'prompt'
  }

  // info plan 模式下只读工具允许，写操作和 shell 需提示
  if (mode === 'plan') {
    if (DEFAULT_SAFE_TOOLS.has(toolName)) {
      return 'allow'
    }
    return 'prompt'
  }

  // info default 模式下安全只读工具自动允许，其余需提示
  if (DEFAULT_SAFE_TOOLS.has(toolName)) {
    return 'allow'
  }
  return 'prompt'
}

// info invocation 级别的 Bash 白名单检查（acceptEdits 模式下）
// info 其他模式退化为 resolveSingleToolAccess 结果
export function resolveClaudeToolInvocationAccess(
  toolName: string,
  input: Record<string, unknown>,
  permissionMode: string,
): ClaudeToolDecision {
  // info 规范化权限模式
  const mode = normalizeClaudePermissionMode(permissionMode)

  // info bypassPermissions 模式下始终允许
  if (mode === 'bypassPermissions') {
    return 'allow'
  }

  // info 基础决策
  const baseDecision = resolveSingleToolAccess(toolName, mode)
  if (baseDecision !== 'prompt') {
    return baseDecision
  }

  // info acceptEdits 模式下检查 Bash 白名单命令
  if (mode === 'acceptEdits' && toolName === 'Bash') {
    if (isAcceptEditsBashInvocation(input)) {
      return 'allow'
    }
  }

  return 'prompt'
}

// info 通配符匹配（支持 * 前缀/后缀模式，如 mcp__server_*）
export function matchesClaudeToolRule(toolName: string, pattern: string): boolean {
  // info 精确匹配
  if (toolName === pattern) {
    return true
  }

  // info 无通配符则不匹配
  if (!pattern.includes('*')) {
    return false
  }

  // info 前缀通配（如 mcp__server_*）
  if (pattern.endsWith('*')) {
    const prefix = pattern.slice(0, -1)
    return toolName.startsWith(prefix)
  }

  // info 后缀通配（如 *_toolName）
  if (pattern.startsWith('*')) {
    const suffix = pattern.slice(1)
    return toolName.endsWith(suffix)
  }

  // info 中间通配（如 mcp__*__tool）
  const parts = pattern.split('*')
  if (parts.length === 2) {
    return toolName.startsWith(parts[0]) && toolName.endsWith(parts[1])
  }

  return false
}

// info 构建 mcp__serverName__toolName 格式的 MCP 工具全名
export function buildClaudeMcpToolName(serverName: string, toolName: string): string {
  return `mcp__${serverName}__${toolName}`
}

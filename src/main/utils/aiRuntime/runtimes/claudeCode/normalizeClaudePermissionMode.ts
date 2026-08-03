// info 合法权限模式列表
const VALID_CLAUDE_PERMISSION_MODES = [
  'default',
  'acceptEdits',
  'bypassPermissions',
  'plan',
  'auto',
] as const

// info 权限模式类型（5 档）
export type ClaudePermissionMode = (typeof VALID_CLAUDE_PERMISSION_MODES)[number]

// info 规范化权限模式：输入校验 + 非法值降级
// info 非字符串或不在白名单中的值，回退到 fallback（默认 'default'）
export function normalizeClaudePermissionMode(
  value: unknown,
  fallback: ClaudePermissionMode = 'default',
): ClaudePermissionMode {
  if (typeof value !== 'string') return fallback
  if (VALID_CLAUDE_PERMISSION_MODES.includes(value as ClaudePermissionMode)) {
    return value as ClaudePermissionMode
  }
  return fallback
}
// info 编码 CLI 工具参数表单字段定义（枚举值与后端 configBuilders/sanitize 白名单保持一致）
import type { CodeCliId } from '../../../../../../../../../shared/types/codeCli';

// info 权限/审批模式枚举（取值与后端 src/main/utils/aiRuntime/codeCli/permissionModes.ts 一致）
export const CLAUDE_PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'] as const;
export const CLAUDE_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh'] as const;
export const CODEX_PERMISSION_MODES = ['readOnly', 'workspace', 'fullAccess'] as const;
export const CODEX_REASONING_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh'] as const;
export const OPEN_CODE_PERMISSION_MODES = ['ask', 'deny'] as const;
export const GEMINI_APPROVAL_MODES = ['default', 'auto_edit', 'plan'] as const;
export const QWEN_APPROVAL_MODES = ['plan', 'default', 'auto-edit', 'auto', 'yolo'] as const;
export const KIMI_PERMISSION_MODES = ['manual', 'auto', 'yolo'] as const;

// info Claude env 布尔开关（键与后端 CLAUDE_MANAGED_ENV_KEYS 白名单一致，onValue 与 cherry 原版一致）
export const CLAUDE_TOGGLE_FIELDS: { envKey: string; label: string; onValue: string }[] = [
  { envKey: 'ENABLE_TOOL_SEARCH', label: '启用工具搜索', onValue: 'true' },
  { envKey: 'CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS', label: '启用 Agent Teams', onValue: '1' },
  { envKey: 'DISABLE_AUTOUPDATER', label: '禁用自动更新', onValue: '1' },
  { envKey: 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', label: '禁用非必要流量', onValue: '1' },
  { envKey: 'CLAUDE_CODE_DISABLE_BUNDLED_SKILLS', label: '禁用内置 Skills', onValue: '1' },
  { envKey: 'DISABLE_COMPACT', label: '禁用自动压缩', onValue: '1' },
  { envKey: 'CLAUDE_CODE_DISABLE_1M_CONTEXT', label: '禁用 1M 上下文', onValue: '1' },
  { envKey: 'CLAUDE_CODE_DISABLE_TERMINAL_TITLE', label: '禁用终端标题', onValue: '1' },
  { envKey: 'DISABLE_EXTRA_USAGE_COMMAND', label: '禁用额外用量命令', onValue: '1' },
  { envKey: 'CLAUDE_CODE_ATTRIBUTION_HEADER', label: '禁用 attribution 头部', onValue: '0' },
];

// info 权限/审批模式选项（含中文标签）
export const PERMISSION_MODE_OPTIONS: Record<string, string> = {
  // Claude
  default: '默认（询问后允许）',
  acceptEdits: '自动接受文件编辑',
  plan: '计划模式（只读）',
  auto: '自动允许',
  bypassPermissions: '绕过所有权限检查',
  // Codex
  readOnly: '只读',
  workspace: '工作区写入',
  fullAccess: '完整访问（高风险）',
  // OpenCode
  ask: '询问',
  deny: '拒绝',
  // Gemini
  auto_edit: '自动编辑',
  // Qwen
  'auto-edit': '自动编辑',
  yolo: '无确认（高风险）',
  // Kimi
  manual: '手动确认',
};

// info Codex 推理强度选项
export const REASONING_EFFORT_OPTIONS: Record<string, string> = {
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
};

// info 是否支持工具参数可视化表单（basic 区）
export function hasToolFields(cliTool: CodeCliId): boolean {
  return new Set([
    'claude-code',
    'openai-codex',
    'gemini-cli',
    'qwen-code',
    'kimi-code',
    'opencode',
    'deepseek-harness',
  ]).has(cliTool);
}

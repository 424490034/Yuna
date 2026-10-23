/**
 * IDE agent 工具审批决策纯核心：shell 三档策略、低风险命令白名单与审批卡片语义映射。
 * 权限规则引擎拆分于 toolPermissionRuleEngine（名称/内容匹配 + deny > ask > allow 解析），
 * 能力工具门拆分于 capabilityGateCore（computer / browser 两级判定），两者经本文件门面重导出，
 * 既有调用方 import 路径保持不变。
 * 无 IO / 无事件，便于单测；调用方（ideChatService）负责交互门与事件推送。
 */

import type { InteractionSafetySettings } from './toolPermissionRuleEngine';

// info 权限规则引擎门面：规则形状、名称/内容匹配与三级优先级解析
export type {
  AgentToolPermissionRule,
  ApprovalToolCall,
  ResolvedToolPermission,
  ShellPermissionMode,
  InteractionSafetySettings,
  ToolPermissionRuleSource,
} from './toolPermissionRuleEngine';
export {
  resolveToolPermissionFromRules,
  hasMatchingAskRule,
  resolveEffectiveToolPermissionRules,
} from './toolPermissionRuleEngine';

// info 能力工具门门面：computer / browser 的两级判定（权限规则 → always 档）
export type {
  CapabilityToolGateAction,
  CapabilityToolGateInput,
  ToolGateDecision,
} from './capabilityGateCore';
export {
  isCapabilityGateToolName,
  resolveCapabilityToolGateAction,
  resolveCapabilityToolGateDecision,
} from './capabilityGateCore';

/** 低风险 shell 白名单：设置允许时跳过确认 */
export function isSafeShellCommandForAutoApprove(cmd: string): boolean {
  const c = cmd.trim();
  if (!c) return false;
  if (/^git\s+(status|diff|log|branch|show|remote\s+-v)\b/i.test(c)) return true;
  if (/^(npm|pnpm|yarn|bun)\s+(test|run\s+test|run\s+lint|run\s+build|version)\b/i.test(c))
    return true;
  if (/^(npx|pnpm\s+dlx)\s+eslint\b/i.test(c)) return true;
  return false;
}

/**
 * Bash 命令是否需要审批门（规则 delegate 之后调用）：
 * always 恒放行；rules 档下安全命令按设置跳过；ask_every_time 恒拦截。
 */
export function shouldGateShellCommand(
  settings: InteractionSafetySettings,
  command: string,
): boolean {
  if (settings.shellPermissionMode === 'always') {
    return false;
  }
  if (settings.shellPermissionMode === 'rules') {
    if (settings.skipSafeShellCommandsConfirm && isSafeShellCommandForAutoApprove(command)) {
      return false;
    }
  }
  return true;
}

/**
 * 写类工具是否需要审批门（规则 delegate 之后调用，与 run_command 三档语义一致）：
 * always 恒放行（「总是执行」模式下写文件不再审阅）；ask_every_time 恒拦截；
 * rules 档沿用 confirmWritesBeforeExecute 开关（细粒度 allow 规则已在一级规则引擎放行）。
 */
export function shouldGateWriteTool(settings: InteractionSafetySettings): boolean {
  if (settings.shellPermissionMode === 'always') {
    return false;
  }
  if (settings.shellPermissionMode === 'ask_every_time') {
    return true;
  }
  return settings.confirmWrites;
}

/** 审批卡片展示语义：shell 显示命令正文，write 显示路径正文 */
export type ApprovalUiKind = 'shell' | 'write';

/**
 * 主进程工具名 → 审批卡片语义映射。
 * 历史上渲染层以旧工具名 Bash 判断导致命令正文不展示，此处统一归一。
 */
export function resolveApprovalUiKind(toolName: string): ApprovalUiKind {
  if (toolName === 'run_command' || toolName === 'Bash' || toolName === 'terminal') {
    return 'shell';
  }
  return 'write';
}

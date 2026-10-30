/**
 * IDE agent 工具审批决策纯核心：shell 三档策略、低风险命令白名单与审批卡片语义映射。
 * 权限规则引擎拆分于 toolPermissionRuleEngine（名称/内容匹配 + deny > ask > allow 解析），
 * 能力工具门拆分于 capabilityGateCore（computer / browser 两级判定），两者经本文件门面重导出，
 * 既有调用方 import 路径保持不变。
 * 另含受限目录审批升级：命中受限目录时无论审批档位（含 always 档）一律升级显式审批，
 * 无交互 UI 场景直接拒绝；deny 策略在规则引擎先行拒绝，优先级不受升级影响。
 * 无 IO / 无事件，便于单测；调用方（ideChatService）负责交互门与事件推送。
 */

import type { InteractionSafetySettings } from './toolPermissionRuleEngine';
import { findRestrictedFolderReason } from './restrictedFolderCore';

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
 * 携带受限目录配置的安全设置视图（InteractionSafetySettings 扩展）：
 * AA4 设置域接线后由 readIdeInteractionSettings 填充；缺省未配置时各档行为不变。
 */
export interface RestrictedFolderSafetySettings extends InteractionSafetySettings {
  /** 受限目录配置条目（支持 ~ 与相对路径，相对条目按会话 cwd 解析） */
  restrictedFolders?: string[];
  /** 会话工作目录（受限目录相对解析与 cwd 判定基准） */
  restrictedFolderCwd?: string;
}

/** 受限目录审批升级结论（ask=显式审批 reject=拒绝） */
export type RestrictedFolderGateAction = 'ask' | 'reject';

/**
 * 受限目录审批升级判定（统一语义）：
 * 命中受限目录时交互场景升级为显式审批、无 UI 场景直接拒绝；未命中返回 undefined。
 * deny 策略在本判定上游（规则引擎）先行拒绝，优先级不受升级影响。
 */
export function resolveRestrictedFolderGateAction(input: {
  restrictedFolders: readonly string[];
  toolName: string;
  args: Record<string, unknown>;
  cwd?: string;
  /** 是否存在交互 UI（审批卡） */
  interactive: boolean;
}): { action: RestrictedFolderGateAction; reason: string } | undefined {
  const reason = findRestrictedFolderReason({
    folders: input.restrictedFolders,
    toolName: input.toolName,
    args: input.args,
    ...(input.cwd !== undefined ? { cwd: input.cwd } : {}),
  });
  if (reason === undefined) {
    return undefined;
  }
  return { action: input.interactive ? 'ask' : 'reject', reason };
}

/**
 * Bash 命令是否需要审批门（规则 delegate 之后调用）：
 * always 恒放行；rules 档下安全命令按设置跳过；ask_every_time 恒拦截。
 * 受限目录命中时优先升级：无论档位（含 always）一律强制审批。
 */
export function shouldGateShellCommand(
  settings: RestrictedFolderSafetySettings,
  command: string,
): boolean {
  // info 受限目录升级：shell 类按 cwd 判定，命中即强审（deny 已在规则引擎先行拒绝）
  const restriction = resolveRestrictedFolderGateAction({
    restrictedFolders: settings.restrictedFolders ?? [],
    toolName: 'run_command',
    args: {},
    cwd: settings.restrictedFolderCwd,
    interactive: true,
  });
  if (restriction !== undefined) {
    return true;
  }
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
 * 受限目录命中时优先升级：带目标路径按目标判定，未携带路径按 cwd 判定，命中即强审。
 */
export function shouldGateWriteTool(
  settings: RestrictedFolderSafetySettings,
  targetPath?: string,
): boolean {
  // info 受限目录升级：写目标在受限目录内时无论档位（含 always）一律强制审批
  const restriction = resolveRestrictedFolderGateAction({
    restrictedFolders: settings.restrictedFolders ?? [],
    toolName: 'write_file',
    args: targetPath !== undefined && targetPath.trim() !== '' ? { path: targetPath } : {},
    cwd: settings.restrictedFolderCwd,
    interactive: true,
  });
  if (restriction !== undefined) {
    return true;
  }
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

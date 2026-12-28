/**
 * IDE agent 工具审批决策纯核心：shell 三档策略、低风险命令白名单与审批卡片语义映射。
 * 权限规则引擎拆分于 toolPermissionRuleEngine（名称/内容匹配 + deny > ask > allow 解析），
 * 能力工具门拆分于 capabilityGateCore（browser 两级判定），两者经本文件门面重导出，
 * 既有调用方 import 路径保持不变。
 * 另含受限目录审批升级：命中受限目录时无论审批档位（含 always 档）一律升级显式审批，
 * 无交互 UI 场景直接拒绝；deny 策略在规则引擎先行拒绝，优先级不受升级影响。
 * 无 IO / 无事件，便于单测；调用方（ideChatService）负责交互门与事件推送。
 */

import path from 'node:path';

import type { InteractionSafetySettings } from './toolPermissionRuleEngine';
import { findRestrictedFolderReason } from './restrictedFolderCore';
// info 调用级工作目录解析：相对目标按工具自报 args.cwd 解析，缺省回落到会话工作目录
import { resolveEffectiveWorkingCwd } from './restrictedFolderArgsCore';
// info 审批目标键派生：受限目录升级判定的按键比对口径（symlink 穿越 + 大小写折叠）
import { approvalKeyForFilePath, restrictedFolderReason } from '../../core/tools/approvalTargets';
// info shell 分段分析：复合命令逐段识别高危，单段复用低风险白名单
import {
  analyzeShellCommand,
  isSafeShellSegmentForAutoApprove,
} from './shellSegmentCore';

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

// info 能力工具门门面：browser 的两级判定（权限规则 → always 档）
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

/**
 * 低风险 shell 白名单：设置允许时跳过确认。
 * 复合命令与高危模式一律不自动放行（保持既有边界，不因分段而放宽）。
 */
export function isSafeShellCommandForAutoApprove(cmd: string): boolean {
  const command = cmd.trim();
  if (!command) return false;
  const analysis = analyzeShellCommand(command);
  if (analysis.compound || analysis.critical) return false;
  return isSafeShellSegmentForAutoApprove(command);
}

/** 官方 DSH 文件/命令工具名 → IDE 既有安全门的工具名口径 */
const OFFICIAL_TOOL_POLICY_ALIASES: Readonly<Record<string, string>> = {
	write: 'write_file',
	Write: 'write_file',
	edit: 'edit_file',
	Edit: 'edit_file',
	apply_patch: 'write_file',
	str_replace_editor: 'edit_file',
	bash: 'run_command',
	pwsh: 'run_command',
	powershell: 'run_command',
	Bash: 'run_command',
};

/**
 * 把官方 DSH 工具名归一为 IDE 权限规则/审批门使用的工具名。
 * 未命中的工具名原样返回。
 */
export function canonicalPolicyToolName(toolName: string): string {
	return OFFICIAL_TOOL_POLICY_ALIASES[toolName] ?? toolName;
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

/** 非本地寻址（URL 形态）判定（URL 目标与目录无涉，不参与受限目录键比对） */
const RESTRICT_FOLDER_URL_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * 从门入参抽取文件目标的审批键（按键比对口径）：
 * path / file_path 字段为本地路径时归一为规范文件键（绝对化 + symlink 穿越 + 大小写折叠），
 * 相对路径按会话 cwd 解析；URL 形态、空值与无路径入参不产键（回落路径口径判定）。
 * @param args 工具门入参（可携带 cwd 覆盖相对路径解析基准）
 * @param cwd 会话工作目录（相对路径解析基准；缺省进程 cwd）
 */
function restrictedFolderTargetKey(
  args: Record<string, unknown>,
  cwd?: string,
): string | undefined {
  const raw = args.path ?? args.file_path ?? args.relPath ?? args.rel_path;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (RESTRICT_FOLDER_URL_PATTERN.test(trimmed)) {
    return undefined;
  }
  // info 工具自报工作目录优先于会话工作目录（与路径口径判定基准一致）
  const base = resolveEffectiveWorkingCwd(args, cwd) ?? cwd ?? process.cwd();
  return approvalKeyForFilePath(path.isAbsolute(trimmed) ? trimmed : path.resolve(base, trimmed));
}

/**
 * 受限目录审批升级判定（统一语义）：
 * 命中受限目录时交互场景升级为显式审批、无 UI 场景直接拒绝；未命中返回 undefined。
 * deny 策略由规则引擎先行拒绝，优先级不受审批升级影响。
 * 判定口径双轨：优先按键比对（symlink 穿越 + 大小写折叠，覆盖相对/绝对/symlink 异写法），
 * 未命中回落既有路径口径（无路径主体的 cwd 判定等覆盖面保持不变）。
 */
export function resolveRestrictedFolderGateAction(input: {
  restrictedFolders: readonly string[];
  toolName: string;
  args: Record<string, unknown>;
  cwd?: string;
  /** 是否存在交互 UI（审批卡） */
  interactive: boolean;
}): { action: RestrictedFolderGateAction; reason: string } | undefined {
  // info 按键比对先行：目标键命中受限目录即升级（URL/无路径目标不产键走回落）
  const targetKey = restrictedFolderTargetKey(input.args, input.cwd);
  const keyReason =
    targetKey !== undefined
      ? restrictedFolderReason(targetKey, input.restrictedFolders, input.cwd)
      : undefined;
  // info 路径口径回落：cwd 主体判定等无键场景覆盖面保持不变
  const reason =
    keyReason ??
    findRestrictedFolderReason({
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
 * @param callCwd 本次调用的工作目录（工具自报 args.cwd，相对值按会话工作区解析）
 */
export function shouldGateShellCommand(
  settings: RestrictedFolderSafetySettings,
  command: string,
  callCwd?: string,
): boolean {
  // info 受限目录升级：shell 类按调用工作目录判定，命中即强审（deny 已在规则引擎先行拒绝）
  const restriction = resolveRestrictedFolderGateAction({
    restrictedFolders: settings.restrictedFolders ?? [],
    toolName: 'run_command',
    args: callCwd !== undefined && callCwd.trim() !== '' ? { cwd: callCwd } : {},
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
 * 受限目录命中时优先升级：目标路径与调用工作目录同判（宁严不宽），命中即强审。
 * @param callCwd 本次调用的工作目录（工具自报 args.cwd，相对值按会话工作区解析）
 */
export function shouldGateWriteTool(
  settings: RestrictedFolderSafetySettings,
  targetPath?: string,
  callCwd?: string,
): boolean {
  // info 受限目录升级：写目标或调用工作目录在受限目录内时无论档位（含 always）一律强制审批
  const args: Record<string, unknown> = {};
  if (targetPath !== undefined && targetPath.trim() !== '') {
    args.path = targetPath;
  }
  if (callCwd !== undefined && callCwd.trim() !== '') {
    args.cwd = callCwd;
  }
  const restriction = resolveRestrictedFolderGateAction({
    restrictedFolders: settings.restrictedFolders ?? [],
    toolName: 'write_file',
    args,
    cwd: settings.restrictedFolderCwd,
    interactive: true,
  });
  if (restriction !== undefined) {
    return true;
  }
  if (settings.shellPermissionMode === 'ask_every_time') {
    return true;
  }
  // info 写确认是独立开关：即使 Shell 为「总是执行」，用户显式开启写前询问也必须生效
  return settings.confirmWrites === true;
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

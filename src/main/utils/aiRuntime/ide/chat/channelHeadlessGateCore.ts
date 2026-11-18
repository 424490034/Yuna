/**
 * 渠道（飞书等无头消息入口）工具权限门纯核心。
 * 规则引擎（avoidPrompt 时 ask 降级 deny）→ 只读白名单（strict 外放行）→
 * shell 三档策略 + 安全白名单 → 写类按 confirmWrites 开关 → 其余放行；
 * 全部拒绝路径返回明确的"无 UI"文案。无 IO / 无事件，便于单测；
 * 调用方（ChannelTurnRunner）负责装配并经 chat 链路透传至 ToolSet 包装层。
 */

import type { HeadlessToolGate } from '../../core/types';
import {
  isSafeShellCommandForAutoApprove,
  resolveEffectiveToolPermissionRules,
  resolveToolPermissionFromRules,
  type AgentToolPermissionRule,
} from './agentApprovalCore';
import { resolveShellPermissionFromRules } from './shellPermissionRuleCore';
import { analyzeShellCommand, isShellExecutionToolName } from './shellSegmentCore';

/** 破坏性命令拒绝文案（无交互场景无法升级为审批） */
const CRITICAL_SHELL_REJECTION =
  '命令包含高危操作，当前机器人会话无法确认，已拒绝执行。';

/** 渠道权限策略（strict/readonly_auto/permissive 三档） */
export type ChannelPermissionPolicy = 'strict' | 'readonly_auto' | 'permissive';

/** 渠道门判定结果（proceed=false 时 rejectionMessage 作为工具结果返回给模型） */
export type ChannelGateDecision =
  | { proceed: true }
  | { proceed: false; rejectionMessage: string };

/** 门控所需的安全设置快照（readIdeInteractionSettings 归一结果子集） */
export interface ChannelGateSafetySettings {
  confirmWrites: boolean;
  shellPermissionMode: 'always' | 'rules' | 'ask_every_time';
  toolPermissionRules: AgentToolPermissionRule[];
  /** 实时权限规则读取器（可选）：桌面端新增规则后渠道门当轮即生效 */
  readLiveToolPermissionRules?: () => AgentToolPermissionRule[];
}

/** 解析渠道权限策略（非法/缺省值回落 readonly_auto） */
export function resolveChannelHeadlessPolicy(raw: unknown): ChannelPermissionPolicy {
  const v = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (v === 'permissive' || v === 'readonly_auto' || v === 'strict') {
    return v;
  }
  return 'readonly_auto';
}

/** 写类工具名：文件与路径变更面 */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'write_file',
  'edit_file',
  'Write',
  'Edit',
  'writeFile',
  'appendFile',
  'deletePath',
  'movePath',
  'copyPath',
  'createDirectories',
  'downloadFile',
  'installCli',
  // info 文件生命周期工具：删除/移动/复制/建目录（snake_case 注册名）
  'delete_path',
  'move_path',
  'copy_path',
  'create_directory',
]);

/** 桌面控制类工具：会注入真实输入，无 UI 渠道一律拒绝（含 allow 规则） */
const CONTROL_TOOL_NAMES: ReadonlySet<string> = new Set(['desktopControl', 'computer']);

/** 只读白名单（收录明确观察类工具；仅 strict 档产生差异） */
const READONLY_TOOL_NAMES: ReadonlySet<string> = new Set([
  'read_file',
  'Read',
  'grep',
  'glob',
  'Grep',
  'Glob',
  'readFile',
  'listDirectory',
  'checkPathExists',
  'searchInFiles',
  'searchInFilesRg',
  'getCurrentTime',
  'getSystemInfo',
  'checkCliInstalled',
]);

/**
 * 渠道无头门单次判定。
 * 结构createHeadlessBeforeExecuteTool（strict 档关闭只读白名单快速路径；
 * 未知工具恒放行——与默认分支一致）。
 */
export function resolveChannelHeadlessDecision(args: {
  toolName: string;
  input: Record<string, unknown> | undefined;
  policy: ChannelPermissionPolicy;
  safety: ChannelGateSafetySettings;
}): ChannelGateDecision {
  const { toolName, input, policy, safety } = args;
  const call = { name: toolName, arguments: input ?? {} };

  // info 生效规则：优先实时读取器（桌面端新增规则后当轮即生效），失败回落轮次快照
  const effectiveRules = resolveEffectiveToolPermissionRules(safety);
  // info shell 复合命令按段聚合裁决；其余工具沿用整条规则匹配
  const isShellTool = isShellExecutionToolName(toolName);

  // info 1. 权限规则引擎：deny 优先；无 UI 场景 ask 视为 deny（avoidPermissionPrompts）
  const permission = isShellTool
    ? resolveShellPermissionFromRules(call, effectiveRules, {
        avoidPermissionPrompts: true,
      })
    : resolveToolPermissionFromRules(call, effectiveRules, {
        avoidPermissionPrompts: true,
      });
  if (permission === 'deny') {
    return { proceed: false, rejectionMessage: '工具调用被当前权限规则拒绝。' };
  }

  // info 1.5 桌面输入：无 UI 渠道无法取得用户批准，任何策略下一律拒绝；
  // info 仅放行停止/取消/强制终止/状态查询这类止损动作
  if (CONTROL_TOOL_NAMES.has(toolName)) {
    const action = typeof input?.action === 'string' ? input.action : '';
    // info 线上 computer 在无头渠道只允许只读能力探测与关闭会话，其余控制一律拒绝
    const stopOnly =
      toolName === 'computer'
        ? action === 'capabilities' || action === 'close'
        : action === 'status' ||
          action === 'stop' ||
          action === 'cancel' ||
          action === 'force_stop';
    if (!stopOnly) {
      return {
        proceed: false,
        rejectionMessage:
          '当前无交互界面，无法确认桌面输入；电脑控制仅允许在 IDE 窗口内交互执行。',
      };
    }
  }

  // info 2. 只读白名单：strict 外直接放行（READONLY_TOOLS 快速路径）
  if (READONLY_TOOL_NAMES.has(toolName) && policy !== 'strict') {
    return { proceed: true };
  }

  // info 3. shell 分支：三档策略 + 安全白名单；
  // info allow 规则在 ask_every_time 档仍拒绝（无 UI 无法确认）
  if (isShellExecutionToolName(toolName)) {
    const mode = safety.shellPermissionMode;
    const command = String(input?.command ?? '').trim();
    // info 破坏性命令保守裁决：无交互不能弹审批，任何档位与 allow 规则都不放行
    if (analyzeShellCommand(command).critical) {
      return { proceed: false, rejectionMessage: CRITICAL_SHELL_REJECTION };
    }
    if (permission === 'allow') {
      return mode === 'ask_every_time'
        ? { proceed: false, rejectionMessage: '当前机器人会话无法处理 shell 执行确认。' }
        : { proceed: true };
    }
    if (mode === 'always') {
      return { proceed: true };
    }
    if (mode === 'rules' && isSafeShellCommandForAutoApprove(command)) {
      return { proceed: true };
    }
    if (policy === 'permissive' && isSafeShellCommandForAutoApprove(command)) {
      return { proceed: true };
    }
    return {
      proceed: false,
      rejectionMessage:
        '当前机器人会话不会弹出 shell 执行确认，请在桌面端放宽权限后重试。',
    };
  }

  // info 4. 写类分支（Write/Edit）：confirmWrites 关闭即放行，permissive 放行
  if (WRITE_TOOL_NAMES.has(toolName)) {
    if (permission === 'allow' || safety.confirmWrites !== true) {
      return { proceed: true };
    }
    if (policy === 'permissive') {
      return { proceed: true };
    }
    return {
      proceed: false,
      rejectionMessage:
        '当前机器人会话不会弹出写入确认，请关闭写入确认或改在桌面端执行。',
    };
  }

  // info 5. 其余工具放行（默认分支）
  return { proceed: true };
}

/**
 * 构建渠道无头门回调（ChannelAdapterRegistry 装配，经 SystemChatOptions 透传至
 * AiRuntimeCore 最终 ToolSet 包装层）。policyRaw 缺省时取 readonly_auto。
 */
export function createChannelHeadlessGate(
  safety: ChannelGateSafetySettings,
  policyRaw?: unknown,
): HeadlessToolGate {
  // info 策略来源：显式传入（Bot 绑定 Agent 的权限档位映射值）优先，缺省回落 readonly_auto
  const policy = resolveChannelHeadlessPolicy(policyRaw);
  return (toolName, input) =>
    resolveChannelHeadlessDecision({
      toolName,
      input:
        input && typeof input === 'object'
          ? (input as Record<string, unknown>)
          : {},
      policy,
      safety,
    });
}

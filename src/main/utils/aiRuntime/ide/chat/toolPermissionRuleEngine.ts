/**
 * 工具权限规则引擎纯核心：规则形状、名称/内容匹配（别名归一 + 轻量 glob）、
 * deny > ask > allow 解析与实时规则读取。
 * 无 IO / 无事件，便于单测；能力门（capabilityGateCore）与审批门均以本引擎做一级判定。
 */

import { globMatch } from './permissionGlobMatch';

/** 工具权限规则（渲染层 settings.agent.toolPermissionRules 元素） */
export interface AgentToolPermissionRule {
  id?: string;
  behavior: 'allow' | 'deny' | 'ask';
  toolName: string;
  ruleContent?: string;
}

/** 审批决策用的工具调用形状（宽松） */
export interface ApprovalToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

/** 规则解析结果：allow 直接放行 / deny 拒绝 / delegate 交给默认闸门 */
export type ResolvedToolPermission = 'allow' | 'deny' | 'delegate';

/** Bash 三档策略（settings.agent.shellPermissionMode） */
export type ShellPermissionMode = 'always' | 'rules' | 'ask_every_time';

/** 交互与安全设置快照（readIdeInteractionSettings 归一结果） */
export interface InteractionSafetySettings {
  confirmWrites: boolean;
  mistakeLimitEnabled: boolean;
  mistakeThreshold: number;
  shellPermissionMode: ShellPermissionMode;
  skipSafeShellCommandsConfirm: boolean;
  shouldAvoidPermissionPrompts: boolean;
  toolPermissionRules: AgentToolPermissionRule[];
  /**
   * 受限目录列表（AA4 设置域）：命中即无论档位强制审批；空数组缺省行为不变
   */
  restrictedFolders?: string[];
  /**
   * 实时权限规则读取器（可选）：审批卡「始终允许」写入的新规则当轮即生效，
   * 读取器缺省时退化为轮次开始时的快照规则。
   */
  readLiveToolPermissionRules?: () => AgentToolPermissionRule[];
}

/** 权限规则来源视图（快照规则 + 可选实时读取器） */
export interface ToolPermissionRuleSource {
  /** 轮次开始时冻结的权限规则快照 */
  toolPermissionRules: AgentToolPermissionRule[];
  /** 实时权限规则读取器（可选） */
  readLiveToolPermissionRules?: () => AgentToolPermissionRule[];
}

/** 规则工具名别名表（小写键）：渲染层旧名/通用名 → 主进程实际工具名 */
const TOOL_NAME_ALIASES: Record<string, readonly string[]> = {
  bash: ['run_command', 'terminal'],
  write: ['write_file'],
  edit: ['edit_file'],
};

/** 规则工具名匹配：空或 * 通配任意；尾部 * 前缀匹配；别名归一（Bash/Write/Edit 等） */
function toolNameMatches(callName: string, ruleToolName: string): boolean {
  const r = ruleToolName.trim();
  if (!r || r === '*') return true;
  if (callName === r) return true;
  // info 别名归一：设置页默认名/旧名（Bash/Write/Edit）等价主进程实际工具名，
  // 否则按默认名配置的 allow/deny 规则永不命中
  const aliases = TOOL_NAME_ALIASES[r.toLowerCase()];
  if (aliases?.includes(callName)) return true;
  if (r.endsWith('*')) {
    return callName.startsWith(r.slice(0, -1));
  }
  return false;
}

/** 规则内容匹配：Bash 匹配命令、写工具匹配路径、其余 JSON 子串 */
function ruleContentMatches(
  call: ApprovalToolCall,
  ruleContent: string | undefined,
): boolean {
  if (ruleContent == null || ruleContent === '') return true;
  const rc = ruleContent.trim();

  // info terminal 与 run_command 同为 shell 通道：Bash 规则的命令匹配语义对两者一致
  if (
    call.name === 'run_command' ||
    call.name === 'Bash' ||
    call.name === 'terminal'
  ) {
    const cmd = String(call.arguments.command ?? '').trim();
    if (!cmd) return false;
    if (rc.includes('*') || rc.includes('?') || rc.includes('[')) {
      return globMatch(rc, cmd);
    }
    return cmd === rc || cmd.startsWith(`${rc} `);
  }

  if (
    call.name === 'write_file' ||
    call.name === 'edit_file' ||
    call.name === 'Write' ||
    call.name === 'Edit'
  ) {
    // info 路径字段兼容：IDE 自建写类工具参数名为 relPath，与 file_path/path 变体一并识别
    const rel = String(
      call.arguments.file_path ??
        call.arguments.path ??
        call.arguments.relPath ??
        call.arguments.rel_path ??
        '',
    ).replace(/\\/g, '/');
    if (!rel) return false;
    if (rc.includes('*') || rc.includes('?') || rc.includes('[')) {
      return globMatch(rc, rel);
    }
    return rel === rc || rel.endsWith(`/${rc}`) || rel.endsWith(rc);
  }

  // info debug（DAP）：ruleContent 匹配 params.action——取 rc 首个空格前 token（「始终允许」
  // info 落库的 ruleContent 为审批摘要串，首 token 即 action），实现 action 级豁免粒度：
  // info 允许 launch 不豁免 evaluate/terminate；rc 为 '*' 豁免全部执行类 action
  if (call.name === 'debug') {
    // info 兼容 action / command 两种承载（装配侧 gate 以 command 传 action，单测以 action 传）
    const action = String(call.arguments.action ?? call.arguments.command ?? '').trim();
    if (!action) return false;
    if (rc === '*') return true;
    return action === rc.split(/\s+/)[0];
  }

  // info 其余工具（含能力工具 computer/browser）走 JSON 子串匹配：
  // info 审批门须以真实调用入参装配 call，带 ruleContent 的规则才能按内容命中
  try {
    return JSON.stringify(call.arguments).includes(rc);
  } catch {
    return false;
  }
}

/** 收集与调用匹配的全部规则 */
function collectMatchingRules(
  call: ApprovalToolCall,
  rules: AgentToolPermissionRule[] | undefined,
): AgentToolPermissionRule[] {
  if (!rules?.length) return [];
  return rules.filter(
    (r) =>
      toolNameMatches(call.name, r.toolName) &&
      ruleContentMatches(call, r.ruleContent),
  );
}

/**
 * 按 toolPermissionRules 解析权限：deny 优先，其次 ask，最后 allow；
 * 无匹配规则返回 delegate（交给三档/写确认等默认闸门）。
 * avoidPrompt 时 ask 视为 deny（无 UI 后台场景）。
 */
export function resolveToolPermissionFromRules(
  call: ApprovalToolCall,
  rules: AgentToolPermissionRule[] | undefined,
  opts?: { avoidPermissionPrompts?: boolean },
): ResolvedToolPermission {
  const matching = collectMatchingRules(call, rules);
  if (matching.length === 0) return 'delegate';

  let hasDeny = false;
  let hasAsk = false;
  let hasAllow = false;
  for (const r of matching) {
    if (r.behavior === 'deny') hasDeny = true;
    else if (r.behavior === 'ask') hasAsk = true;
    else hasAllow = true;
  }

  if (hasDeny) return 'deny';
  if (hasAsk) {
    return opts?.avoidPermissionPrompts ? 'deny' : 'delegate';
  }
  if (hasAllow) return 'allow';
  return 'delegate';
}

/**
 * 是否存在命中调用的 ask 规则。
 * 用于区分「无匹配规则 delegate」与「命中 ask 规则 delegate」——
 * 后者在 URL 设备写等无默认闸门的工具名上需强制审批，避免 ask 被静默忽略。
 */
export function hasMatchingAskRule(
  call: ApprovalToolCall,
  rules: AgentToolPermissionRule[] | undefined,
): boolean {
  return collectMatchingRules(call, rules).some((r) => r.behavior === 'ask');
}

/**
 * 取当前生效的工具权限规则：优先实时读取器（审批卡「始终允许」写入后当轮即生效），
 * 读取异常或返回非数组时回落轮次快照，读取失败不外抛（不打断审批门判定）。
 */
export function resolveEffectiveToolPermissionRules(
  source: ToolPermissionRuleSource,
): AgentToolPermissionRule[] {
  const live = source.readLiveToolPermissionRules;
  if (typeof live === 'function') {
    try {
      const rules = live();
      if (Array.isArray(rules)) {
        return rules;
      }
    } catch {
      // info 实时读取失败：回落轮次快照规则，判定流程不中断
    }
  }
  return Array.isArray(source.toolPermissionRules) ? source.toolPermissionRules : [];
}

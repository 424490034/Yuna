/**
 * IDE agent 工具审批决策纯核心：权限规则引擎（deny > ask > allow）、
 * Bash 三档策略、低风险命令白名单与审批卡片语义映射。
 * 无 IO / 无事件，便于单测；调用方（ideChatService）负责交互门与事件推送。
 */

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

/**
 * 轻量 glob 匹配（支持 * ? ** [seq] [!seq]，忽略大小写）。
 * 采用 minimatch nocase+dot 语义：单 '*'/'?' 不跨越路径分隔符 '/'（单段匹配），
 * 双星 '**' 跨目录段（后随分隔符时可匹配零个目录段）；规则匹配场景（路径/命令）够用且零依赖。
 */
function globMatch(pattern: string, value: string): boolean {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] ?? '';
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        // info '**' 跨目录段：'**/' 吞并分隔符（可匹配零段），独立 '**' 匹配任意字符
        if (pattern[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i += 1;
        }
      } else {
        // info 单 '*' 不跨 '/'（minimatch 单段语义，防止 allow 规则意外放行多段路径）
        re += '[^/]*';
      }
    } else if (ch === '?') {
      // info 单 '?' 不跨 '/'（minimatch 单段语义）
      re += '[^/]';
    } else if (ch === '[') {
      const close = pattern.indexOf(']', i + 1);
      if (close === -1) {
        re += '\\[';
      } else {
        let seq = pattern.slice(i + 1, close);
        const negated = seq.startsWith('!');
        if (negated) seq = seq.slice(1);
        re += `[${negated ? '^' : ''}${seq.replace(/[\\\]]/g, '\\$&')}]`;
        i = close;
      }
    } else {
      re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`^${re}$`, 'i').test(value);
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

/** 能力工具名集合：桌面控制与外置浏览器 */
const CAPABILITY_GATE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'computer',
  'browser',
]);

/** 能力工具默认闸门动作：pass 放行 / ask 逐次询问 */
export type CapabilityToolGateAction = 'pass' | 'ask';

/** 工具门决策结果：pass 放行 / ask 走交互审批 / reject 直接拒绝（规则 deny） */
export interface ToolGateDecision {
  action: 'pass' | 'ask' | 'reject';
  /** reject/ask 时的提示文案 */
  reason?: string;
}

/** 能力工具审批门判定入参 */
export interface CapabilityToolGateInput {
  /** 安全设置快照（含实时规则读取器） */
  safety: InteractionSafetySettings;
  /** 能力工具名（computer / browser） */
  toolName: string;
  /** 工具调用形状（规则匹配用） */
  call: ApprovalToolCall;
}

/** 是否能力工具名（桌面控制 / 外置浏览器） */
export function isCapabilityGateToolName(toolName: string): boolean {
  return CAPABILITY_GATE_TOOL_NAMES.has(toolName);
}

/**
 * 能力工具（桌面 / 浏览器）默认闸门动作：
 * always 档（总是执行）放行；rules 与 ask_every_time 档逐次询问。
 */
export function resolveCapabilityToolGateAction(
  safety: Pick<InteractionSafetySettings, 'shellPermissionMode'>,
  toolName: string,
): CapabilityToolGateAction {
  if (!isCapabilityGateToolName(toolName)) {
    return 'pass';
  }
  return safety.shellPermissionMode === 'always' ? 'pass' : 'ask';
}

/**
 * 能力工具（桌面 / 浏览器）审批门决策（纯函数）：
 * 一级权限规则（deny 拒绝 > ask 询问 > allow 放行）→ 二级默认闸门（always 档放行，其余逐次询问）。
 * 规则取实时读取器结果，审批卡「始终允许」写入后当轮即生效。
 */
export function resolveCapabilityToolGateDecision(
  input: CapabilityToolGateInput,
): ToolGateDecision {
  const { safety, toolName, call } = input;
  const rules = resolveEffectiveToolPermissionRules(safety);
  const permission = resolveToolPermissionFromRules(call, rules, {
    avoidPermissionPrompts: safety.shouldAvoidPermissionPrompts,
  });
  if (permission === 'deny') {
    return { action: 'reject', reason: '工具调用被权限规则拒绝。' };
  }
  if (permission === 'allow') {
    return { action: 'pass' };
  }
  // info ask 规则优先于默认闸门与 always 档：命中 ask 时强制审批
  if (hasMatchingAskRule(call, rules)) {
    return { action: 'ask', reason: `用户未批准此次操作（${toolName}）。` };
  }
  if (resolveCapabilityToolGateAction(safety, toolName) === 'pass') {
    return { action: 'pass' };
  }
  return {
    action: 'ask',
    reason: `用户未批准此次${toolName === 'computer' ? '桌面' : '浏览器'}操作。`,
  };
}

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

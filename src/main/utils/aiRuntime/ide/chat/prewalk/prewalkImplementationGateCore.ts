/**
 * prewalkImplementationGateCore — 「实现即交接」判定纯核心
 *
 * 口径：
 * - 只有 write tier 的 xd 设备操作、直接 edit/write 文件才算实现；
 * - exec tier 设备、proc stdin、agent 消息等协调类写入不算实现；
 * - touchesNoFiles（本轮无文件写入）与失败结果不算实现；
 * - 关闭开关时零变化（恒不触发）。
 *
 * 与 prewalkCore 的轮内步骤检查相互独立：本核心只负责实现动作识别与一次性交接判定。
 */

/** 实现判定配置（默认关闭） */
export interface PrewalkImplementationConfig {
  /** 是否启用「实现即交接」判定 */
  enabled: boolean;
}

/** 判定配置解析（任何非严格 true 均视为关闭） */
export function parsePrewalkImplementationConfig(raw: unknown): PrewalkImplementationConfig {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return { enabled: record.enabled === true };
}

/** 写入目标类别 */
export type PrewalkWriteTargetKind = 'file' | 'agent' | 'proc' | 'xd' | 'other';

/** xd 派发元数据（由派发点固化，判定时读取） */
export interface PrewalkXdevMeta {
  /** 被派发工具的审批档位 */
  tier?: 'read' | 'write' | 'exec';
  /** 被派发工具的只读声明 */
  readOnlyHint?: boolean;
}

/** 单条工具结果观测（由调用方从 step 结果归一） */
export interface PrewalkToolObservation {
  /** 工具名 */
  toolName: string;
  /** 工具调用 id（关联 xd 派发元数据） */
  toolCallId?: string;
  /** 工具入参（write/edit 的 path 用于识别目标类别） */
  input?: Record<string, unknown>;
  /** 结果是否失败 */
  isError?: boolean;
  /** 本轮是否未触碰文件（显式 true 时不算实现） */
  touchesNoFiles?: boolean;
  /** xd 派发元数据 */
  xdev?: PrewalkXdevMeta;
}

/** 判定结论 */
export interface PrewalkImplementationClassification {
  /** 是否构成实现动作 */
  isImplementation: boolean;
  /** 判定说明（矩阵可追溯） */
  reason: string;
}

/** 直接写文件工具名（大小写不敏感） */
const DIRECT_FILE_WRITE_TOOLS: ReadonlySet<string> = new Set([
  'edit',
  'edit_file',
  'write',
  'write_file',
  'apply_patch',
  'openclawapplypatch',
  'multi_edit',
  'ast_edit',
]);

/** 计划/协调类工具（只更新计划或状态，不落文件） */
const PLAN_OR_COORDINATION_TOOLS: ReadonlySet<string> = new Set([
  'todowrite',
  'todo_write',
  'exit_plan_mode',
  'enter_plan_mode',
  'ask_user_question',
]);

/** 从入参读取路径候选 */
function readPath(input: Record<string, unknown> | undefined): string {
  if (!input) {
    return '';
  }
  for (const key of ['path', 'file_path', 'url', 'target']) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return '';
}

/** 解析写入目标类别 */
export function resolvePrewalkWriteTargetKind(input: Record<string, unknown> | undefined): {
  kind: PrewalkWriteTargetKind;
  path: string;
} {
  const path = readPath(input);
  const lower = path.toLowerCase();
  if (lower.startsWith('xd://')) {
    return { kind: 'xd', path };
  }
  if (lower.startsWith('agent://')) {
    return { kind: 'agent', path };
  }
  if (lower.startsWith('proc://')) {
    return { kind: 'proc', path };
  }
  // info 其余内部 URL 协议（out://、memory://、history:// 等）为状态/协调写入，不是文件实现
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path) && !lower.startsWith('file://')) {
    return { kind: 'other', path };
  }
  if (!path) {
    return { kind: 'file', path };
  }
  return { kind: 'file', path };
}

/**
 * 从计划/工具目标推导本轮是否未触碰文件。
 * 计划类工具（TodoWrite/exit_plan_mode 等）与 agent/proc/内部 URL 目标均视为未触碰文件；
 * 直接文件写入（edit/write 且目标为文件路径）返回 false。
 * @param observation 工具名与入参
 * @returns 未触碰文件返回 true
 */
export function derivePrewalkTouchesNoFiles(input: {
  /** 工具名 */
  toolName: string;
  /** 工具入参 */
  input?: Record<string, unknown>;
}): boolean {
  const toolName = input.toolName.trim().toLowerCase();
  if (PLAN_OR_COORDINATION_TOOLS.has(toolName)) {
    return true;
  }
  const kind = resolvePrewalkWriteTargetKind(input.input).kind;
  // info xd 设备 write 档属于实现动作，不能标记为“未触碰文件”短路分类
  return kind !== 'file' && kind !== 'xd';
}

/**
 * 判定单条工具结果是否构成实现动作。
 *
 * 矩阵：
 * - 关闭 / 失败 / touchesNoFiles → 否；
 * - 直接 edit/write 文件类目标 → 是；
 * - agent 消息、proc stdin → 否（协调，不是实现）；
 * - xd 设备：仅 tier=write 且未声明 readOnlyHint → 是；read/exec/缺失 → 否。
 */
export function classifyPrewalkImplementation(
  config: PrewalkImplementationConfig,
  observation: PrewalkToolObservation,
): PrewalkImplementationClassification {
  if (!config.enabled) {
    return { isImplementation: false, reason: '开关关闭' };
  }
  if (observation.isError === true) {
    return { isImplementation: false, reason: '工具结果失败' };
  }
  if (observation.touchesNoFiles === true) {
    return { isImplementation: false, reason: '本轮未触碰文件（touchesNoFiles）' };
  }
  const toolName = observation.toolName.trim().toLowerCase();
  const target = resolvePrewalkWriteTargetKind(observation.input);
  if (target.kind === 'xd') {
    const tier = observation.xdev?.tier;
    if (tier !== 'write') {
      return {
        isImplementation: false,
        reason: `xd 设备档位为 ${tier ?? '缺失'}（仅 write 计为实现）`,
      };
    }
    if (observation.xdev?.readOnlyHint === true) {
      return { isImplementation: false, reason: 'xd 设备声明只读（readOnlyHint）' };
    }
    return { isImplementation: true, reason: 'xd 设备 write 档位变更操作' };
  }
  if (target.kind === 'agent') {
    return { isImplementation: false, reason: 'agent:// 为代理消息（协调，不是实现）' };
  }
  if (target.kind === 'proc') {
    return { isImplementation: false, reason: 'proc:// 为进程 stdin（协调，不是实现）' };
  }
  if (target.kind === 'other') {
    return { isImplementation: false, reason: '内部 URL 状态写入（协调，不是文件实现）' };
  }
  if (DIRECT_FILE_WRITE_TOOLS.has(toolName)) {
    return { isImplementation: true, reason: '直接 edit/write 文件' };
  }
  return { isImplementation: false, reason: '非实现类工具' };
}

/** 观察批次结论 */
export interface PrewalkImplementationBatchResult {
  /** 本批是否触发实现交接（一次性） */
  handoff: boolean;
  /** 命中判定说明 */
  reason?: string;
}

/** 实现判定跟踪器（每轮一份） */
export interface PrewalkImplementationTracker {
  /** 观察一批工具结果；首次命中实现动作返回 handoff=true 且此后恒为 false */
  observe(observations: readonly PrewalkToolObservation[]): PrewalkImplementationBatchResult;
  /** 是否已触发交接 */
  fired(): boolean;
  /** 重置轮次状态 */
  reset(): void;
}

/**
 * 创建实现判定跟踪器：一次轮次内只触发一次交接，避免重复切模型。
 */
export function createPrewalkImplementationTracker(
  config: PrewalkImplementationConfig,
): PrewalkImplementationTracker {
  let fired = false;
  return {
    observe(observations) {
      if (!config.enabled || fired) {
        return { handoff: false };
      }
      for (const observation of observations) {
        const verdict = classifyPrewalkImplementation(config, observation);
        if (verdict.isImplementation) {
          fired = true;
          return { handoff: true, reason: verdict.reason };
        }
      }
      return { handoff: false };
    },
    fired: () => fired,
    reset: () => {
      fired = false;
    },
  };
}

/**
 * Research 本地策略核心：默认关闭、显式启用、预算上限、命令/工具白名单与来源网络门禁。
 * 仅做纯计算，不发起网络请求、不执行命令。
 */

import type {
  ResearchBudgetInput,
  ResearchGuardResult,
  ResearchPolicy,
  ResearchPolicyOverrides,
  ResearchStopReason,
} from './researchTypes';

export type {
  ResearchBudgetInput,
  ResearchGuardResult,
  ResearchPolicy,
  ResearchPolicyOverrides,
  ResearchStopReason,
} from './researchTypes';

/** 默认最大迭代次数 */
export const DEFAULT_MAX_ITERATIONS = 20;

/** 默认最大运行时长（毫秒） */
export const DEFAULT_MAX_DURATION_MS = 10 * 60_000;

/** 迭代硬上限 */
export const HARD_MAX_ITERATIONS = 100;

/** 运行时长硬上限（毫秒） */
export const HARD_MAX_DURATION_MS = 60 * 60_000;

/** 运行时长下界（毫秒） */
export const MIN_MAX_DURATION_MS = 1_000;

/** 默认允许命令白名单 */
export const DEFAULT_ALLOWED_COMMANDS: readonly string[] = [
  'git',
  'node',
  'pnpm',
  'npm',
  'npx',
  'jest',
  'tsc',
  'eslint',
  'python',
  'pytest',
  'cargo',
  'go',
  'make',
];

/** 默认允许工具白名单 */
export const DEFAULT_ALLOWED_TOOLS: readonly string[] = ['read', 'grep', 'find', 'list', 'run'];

/** 默认具名来源白名单（空表示仅允许本地路径） */
export const DEFAULT_ALLOWED_SOURCES: readonly string[] = [];

/** 本地限定恒为 true（策略不可放开外发） */
const LOCAL_ONLY = true;

/**
 * 将可选数值收敛到 [min, max] 的整数区间。
 * @param value 原始值
 * @param fallback 缺省值
 * @param min 下界
 * @param max 上界
 * @returns 收敛后的整数
 */
function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  // info 非有限值一律回落到缺省值
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * 归一化白名单：去空白、转小写并去重。
 * @param values 原始白名单（缺省时使用后备值）
 * @param fallback 后备白名单
 * @returns 归一化后的白名单
 */
function normalizeList(values: readonly string[] | undefined, fallback: readonly string[]): readonly string[] {
  const source = values ?? fallback;
  /** 去重集合 */
  const result = new Set<string>();
  for (const value of source) {
    // info 空白项不进入白名单
    const normalized = value.trim().toLowerCase();
    if (normalized.length > 0) {
      result.add(normalized);
    }
  }
  return [...result];
}

/**
 * 提取命令的可执行文件名（支持路径与 .exe 后缀）。
 * @param command 命令或命令行
 * @returns 归一化命令名（空命令返回空串）
 */
function commandNameOf(command: string): string {
  /** 去空白后的命令行 */
  const trimmed = command.trim();
  if (trimmed.length === 0) {
    return '';
  }
  /** 第一个命令片段 */
  const first = trimmed.split(/\s+/)[0] ?? '';
  /** 统一分隔符后的 basename */
  const baseName = first.replace(/\\/g, '/').split('/').pop() ?? first;
  return baseName.replace(/\.exe$/i, '').toLowerCase();
}

/**
 * 判断来源是否为网络地址。
 * @param source 来源文本
 * @returns 是否为网络来源
 */
function isNetworkSource(source: string): boolean {
  // info 显式网络协议与协议相对地址均视为网络来源
  return /^(?:https?|wss?|ftp|sftp):\/\//i.test(source) || source.startsWith('//');
}

/**
 * 判断来源是否为本地路径。
 * @param source 来源文本
 * @returns 是否为本地路径来源
 */
function isLocalPathSource(source: string): boolean {
  // info file 协议与包含路径分隔符的文本按本地路径处理
  return /^file:\/\//i.test(source) || /[\\/]/.test(source);
}

/**
 * 解析 Research 生效策略。
 * @param overrides 策略覆盖项
 * @returns 收敛后的生效策略
 */
export function resolveResearchPolicy(overrides?: ResearchPolicyOverrides): ResearchPolicy {
  return {
    // info 只有显式传入 true 才启用
    enabled: overrides?.enabled === true,
    // info 本地限定不可被覆盖关闭
    localOnly: LOCAL_ONLY,
    maxIterations: clampInt(overrides?.maxIterations, DEFAULT_MAX_ITERATIONS, 1, HARD_MAX_ITERATIONS),
    maxDurationMs: clampInt(overrides?.maxDurationMs, DEFAULT_MAX_DURATION_MS, MIN_MAX_DURATION_MS, HARD_MAX_DURATION_MS),
    allowedCommands: normalizeList(overrides?.allowedCommands, DEFAULT_ALLOWED_COMMANDS),
    allowedTools: normalizeList(overrides?.allowedTools, DEFAULT_ALLOWED_TOOLS),
    allowedSources: normalizeList(overrides?.allowedSources, DEFAULT_ALLOWED_SOURCES),
  };
}

/**
 * 校验命令是否在允许白名单内。
 * @param command 命令或命令行
 * @param policy 生效策略
 * @returns 门禁判定结果
 */
export function checkResearchCommand(command: string, policy: ResearchPolicy): ResearchGuardResult {
  // info 未启用时一律拒绝
  if (!policy.enabled) {
    return { allowed: false, reason: 'disabled' };
  }
  /** 归一化命令名 */
  const name = commandNameOf(command);
  if (name.length === 0) {
    return { allowed: false, reason: 'command-denied' };
  }
  return policy.allowedCommands.includes(name)
    ? { allowed: true, reason: null }
    : { allowed: false, reason: 'command-denied' };
}

/**
 * 校验工具是否在允许白名单内。
 * @param tool 工具名
 * @param policy 生效策略
 * @returns 门禁判定结果
 */
export function checkResearchTool(tool: string, policy: ResearchPolicy): ResearchGuardResult {
  // info 未启用时一律拒绝
  if (!policy.enabled) {
    return { allowed: false, reason: 'disabled' };
  }
  /** 归一化工具名 */
  const name = tool.trim().toLowerCase();
  if (name.length === 0) {
    return { allowed: false, reason: 'tool-denied' };
  }
  return policy.allowedTools.includes(name)
    ? { allowed: true, reason: null }
    : { allowed: false, reason: 'tool-denied' };
}

/**
 * 校验研究来源：网络来源始终拒绝，本地路径放行，具名来源需显式白名单。
 * @param source 来源文本
 * @param policy 生效策略
 * @returns 门禁判定结果
 */
export function checkResearchSource(source: string, policy: ResearchPolicy): ResearchGuardResult {
  // info 未启用时一律拒绝
  if (!policy.enabled) {
    return { allowed: false, reason: 'disabled' };
  }
  /** 去空白后的来源 */
  const trimmed = source.trim();
  if (trimmed.length === 0) {
    return { allowed: false, reason: 'source-denied' };
  }
  // info 网络门禁不可被白名单绕过
  if (isNetworkSource(trimmed)) {
    return { allowed: false, reason: 'network-denied' };
  }
  // info 本地路径来源直接放行
  if (isLocalPathSource(trimmed)) {
    return { allowed: true, reason: null };
  }
  return policy.allowedSources.includes(trimmed.toLowerCase())
    ? { allowed: true, reason: null }
    : { allowed: false, reason: 'source-denied' };
}

/**
 * 按迭代和时长评估是否应当停止。
 * @param input 预算判定输入
 * @returns 停止原因（无需停止时为 null）
 */
export function evaluateResearchBudget(input: ResearchBudgetInput): ResearchStopReason | null {
  // info 未启用时立即停止
  if (!input.policy.enabled) {
    return 'disabled';
  }
  /** 非负迭代次数 */
  const iteration = Number.isFinite(input.iteration) ? Math.max(0, Math.floor(input.iteration)) : 0;
  /** 非负运行时长 */
  const elapsedMs = Number.isFinite(input.elapsedMs) ? Math.max(0, input.elapsedMs) : 0;
  if (iteration >= input.policy.maxIterations) {
    return 'iteration-limit';
  }
  if (elapsedMs >= input.policy.maxDurationMs) {
    return 'duration-limit';
  }
  return null;
}

/**
 * compactionSettings — 压缩配置类型面 + 阈值解析/匹配/应用纯函数（#12）
 *
 * 口径（蓝本 compaction/compaction.ts 配置类型 + config/compaction-threshold.ts 阈值语义）：
 * - CompactionSettings 配置形状与缺省组按蓝本逐字移植（thresholdPercent/thresholdTokens 以 -1
 *   表「未设置」，baseWindowTokens 为窗口替身，reserveTokens 未设置态是配额派生信号）；
 * - 常量三件：DEFAULT_RESERVE_TOKENS=16384 / COMPACTION_RECOVERY_BAND=0.8 /
 *   MAX_SUMMARY_TOKENS=DEFAULT_RESERVE_TOKENS（摘要上限镜像 reserve，防大窗口摘要膨胀）；
 * - 阈值条目三形态：正整数 token 基准 / "N%" 百分比 / "fN" 固定触发（仅模型条目允许）；
 * - matchModelCompactionThreshold：精确 provider/model-id 优先，其次最长 * 前缀；
 * - applyCompactionThresholdPair：非 fixed 的 token 条目转为 baseWindowTokens（所配置
 *   策略缩放的基准）并清全局固定阈值；fixed/percent 条目直接替换阈值双字段；
 * - parseCompactionPointInput/formatCompactionPointInput：持久化文本与阈值对互逆。
 *
 * 零运行时依赖（不感知 SDK/压缩链路），触发/摘要链路仍由 chatContextCore 承担，
 * 本文件只提供配置层真相（12.5 K 行界定：只动配置层，不改触发/摘要行为）。
 */

/** 压缩策略族（off 关闭压缩链路） */
export type CompactionStrategy = 'context-full' | 'handoff' | 'shake' | 'snapcompact' | 'off';

/** 压缩配置形状（蓝本 CompactionSettings 项目裁剪子集） */
export interface CompactionSettings {
  /** 压缩总开关 */
  enabled: boolean;
  /** 压缩策略（缺省 context-full） */
  strategy?: CompactionStrategy;
  /** 触发百分比（-1 = 未设置；生效值域 (0, 100]） */
  thresholdPercent?: number;
  /** 固定触发 token 数（-1 = 未设置；>0 时优先于百分比） */
  thresholdTokens?: number;
  /**
   * 窗口替身：百分比/预留式阈值计算时取代真实上下文窗口（>0 且小于窗口才生效）；
   * 正 thresholdTokens 仍以真实窗口校验。按模型压缩限额设置
   */
  baseWindowTokens?: number;
  /** 轮中压缩开关（缺省 true） */
  midTurnEnabled?: boolean;
  /**
   * 窗口下方为下一轮 prompt+响应预留的 token 数。
   * 未设置态是配额派生信号（允许小窗口恢复以比例预留替换缺省）；显式设置（即使等于缺省）一律照用
   */
  reserveTokens?: number;
  /** 保留最近上下文 token 数 */
  keepRecentTokens: number;
  /** 压缩后自动续跑（缺省 true） */
  autoContinue?: boolean;
  /**
   * 常规历史摘要输出预算（token）。
   * 未设置（undefined / <=0）时沿用 min(0.8 × reserveTokens, MAX_SUMMARY_TOKENS)；
   * 显式设置时按摘要模型 maxTokens 收敛，防止大窗口摘要不收敛。
   */
  summaryMaxTokens?: number;
  /**
   * handoff 生成墙钟超时（秒）；0 / 未设置 = 关闭。
   * 超时按失败处理并回落下一压缩方法，不等同于用户取消。
   */
  handoffTimeoutSeconds?: number;
}

/** reserveTokens 未设置时的缺省预留 */
export const DEFAULT_RESERVE_TOKENS = 16384;

/**
 * 压缩触发线之下的迟滞带（比例）：维护轮残量 ≤ threshold × band 才视为压力解除。
 * 防每轮只回收涓滴、恰好压线造成自动续跑死循环；kept tail 尺寸也以落入本带为目标
 */
export const COMPACTION_RECOVERY_BAND = 0.8;

/**
 * 压缩摘要硬上限：floor(0.8 × reserveTokens)，有效 reserve 至少为窗口 15%，
 * 大窗口下摘要预算会授权到 ~120k token——该量级模型只会照抄而非压缩，且输出是最慢
 * 最贵的 token 类；绝对封顶让压缩比随窗口增大继续改善。镜像缺省 reserve，不引入新调参常量
 */
export const MAX_SUMMARY_TOKENS = DEFAULT_RESERVE_TOKENS;

/** 缺省压缩配置（reserveTokens 有意缺席：未设置态即「用户未选预留」的派生信号） */
export const DEFAULT_COMPACTION_SETTINGS: CompactionSettings = {
  enabled: true,
  strategy: 'context-full',
  thresholdPercent: -1,
  thresholdTokens: -1,
  midTurnEnabled: true,
  keepRecentTokens: 20000,
  autoContinue: true,
};

/** 摘要预算解析入参 */
export interface SummaryMaxTokensParams {
  /** 当前预留 token（<=0 时按 DEFAULT_RESERVE_TOKENS 计算） */
  reserveTokens: number;
  /** 显式配置的摘要输出预算（undefined / <=0 视为未设置） */
  configured?: number;
  /** 摘要模型自身的输出上限（存在时收敛） */
  modelMaxTokens?: number;
  /** 恢复带比例（缺省 COMPACTION_RECOVERY_BAND） */
  recoveryBand?: number;
  /** 默认摘要硬上限（缺省 MAX_SUMMARY_TOKENS） */
  hardCeiling?: number;
}

/**
 * 解析常规历史摘要输出预算：
 * 未配置 → floor(min(recoveryBand × reserve, hardCeiling))；
 * 已配置 → 直接采用并 clamp 到摘要模型 maxTokens（不套默认硬上限，尊重显式调参）。
 * @param params 预算解析入参
 * @returns 摘要输出 token 预算（至少 1）
 */
export function resolveSummaryMaxTokens(params: SummaryMaxTokensParams): number {
  const reserve =
    Number.isFinite(params.reserveTokens) && params.reserveTokens > 0
      ? params.reserveTokens
      : DEFAULT_RESERVE_TOKENS;
  const configured = params.configured;
  // info 未设置（undefined / 非正 / 非有限数）：沿用默认派生预算
  if (
    configured === undefined ||
    !Number.isFinite(configured) ||
    configured <= 0
  ) {
    const band =
      typeof params.recoveryBand === 'number' && Number.isFinite(params.recoveryBand)
        ? params.recoveryBand
        : COMPACTION_RECOVERY_BAND;
    const hardCeiling =
      typeof params.hardCeiling === 'number' && Number.isFinite(params.hardCeiling)
        ? params.hardCeiling
        : MAX_SUMMARY_TOKENS;
    return Math.max(1, Math.floor(Math.min(band * reserve, hardCeiling)));
  }
  // info 显式配置：仅收敛到摘要模型输出上限，不额外套默认硬上限
  let budget = Math.floor(configured);
  if (
    typeof params.modelMaxTokens === 'number' &&
    Number.isFinite(params.modelMaxTokens) &&
    params.modelMaxTokens > 0
  ) {
    budget = Math.min(budget, Math.floor(params.modelMaxTokens));
  }
  return Math.max(1, budget);
}

/**
 * 解析 handoff 墙钟超时毫秒：0 / undefined / 非法 → 0（关闭），
 * 正有限秒数 → floor(秒 × 1000)。
 * @param configuredSeconds 配置的秒数
 * @returns 超时毫秒（0 表示不设限）
 */
export function resolveHandoffTimeoutMs(configuredSeconds?: number): number {
  if (
    configuredSeconds === undefined ||
    !Number.isFinite(configuredSeconds) ||
    configuredSeconds <= 0
  ) {
    return 0;
  }
  return Math.max(1, Math.floor(configuredSeconds * 1000));
}

/** 单条压缩阈值：正 token 数（90000）或百分比串（"80%"）；模型条目另收固定触发（"f90000"）；null 清除继承 */
export type AgentCompactionThresholdOverride = number | string | null;

/** 阈值双字段（percent/tokens 二选一生效，另一个恒 -1） */
export interface CompactionThresholdPair {
  /** 触发百分比（-1 = 不生效） */
  thresholdPercent: number;
  /** 触发 token 数（-1 = 不生效；>0 时为基准或精确触发） */
  thresholdTokens: number;
  /** 仅模型条目：thresholdTokens 为精确触发（"f90000"）而非策略缩放基准 */
  fixed?: true;
}

/** 百分比形态匹配 */
const PERCENT_PATTERN = /^(\d+(?:\.\d+)?)%$/;
/** 固定触发形态匹配（f 前缀，大小写不敏感） */
const FIXED_ENTRY_PATTERN = /^f(\d+)$/i;

/**
 * 解析单条阈值（allowFixed 控制 f 前缀是否可用）。
 * @param entry 原始条目（数字/字符串）
 * @param allowFixed 是否允许固定触发形态（模型条目 true，代理条目 false）
 * @returns 阈值对；非法输入返回 undefined
 */
export function parseThresholdEntry(entry: unknown, allowFixed: boolean): CompactionThresholdPair | undefined {
  if (typeof entry === 'number') {
    if (Number.isSafeInteger(entry) && entry > 0) {
      return { thresholdPercent: -1, thresholdTokens: entry };
    }
    return undefined;
  }
  if (typeof entry !== 'string') {
    return undefined;
  }
  const text = entry.trim();
  const fixed = allowFixed ? FIXED_ENTRY_PATTERN.exec(text) : null;
  if (fixed) {
    const tokens = Number(fixed[1]);
    if (Number.isSafeInteger(tokens) && tokens > 0) {
      return { thresholdPercent: -1, thresholdTokens: tokens, fixed: true };
    }
    return undefined;
  }
  const match = PERCENT_PATTERN.exec(text);
  const percent = match ? Number(match[1]) : Number.NaN;
  if (percent > 0 && percent <= 100) {
    return { thresholdPercent: percent, thresholdTokens: -1 };
  }
  return undefined;
}

/** 校验映射值形状（非对象抛错，含数组类型描述） */
function assertThresholdMapValue(value: unknown, settingId: string, keyNoun: string): void {
  if (value === undefined || value === null) {
    return;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    const received = Array.isArray(value) ? 'an array' : `a ${typeof value}`;
    throw new Error(
      `Invalid ${settingId}: expected a map of ${keyNoun} to token count or percentage, got ${received}.`,
    );
  }
}

/**
 * 校验 agent 阈值映射并逐条归一为阈值对；null 条目清除低层继承（不产出键）。
 * @param value 原始映射
 * @returns 键 → 阈值对
 */
export function validateAgentCompactionThresholdOverrides(value: unknown): Record<string, CompactionThresholdPair> {
  assertThresholdMapValue(value, 'task.agentCompactionThresholdOverrides', 'agent name');
  const thresholds: Record<string, CompactionThresholdPair> = {};
  if (typeof value !== 'object' || value === null) {
    return thresholds;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null) {
      continue;
    }
    const threshold = parseThresholdEntry(entry, false);
    if (!threshold) {
      throw new Error(
        `Invalid task.agentCompactionThresholdOverrides.${key}: expected a positive integer token count or a percentage in (0, 100], got ${String(entry)}`,
      );
    }
    thresholds[key] = threshold;
  }
  return thresholds;
}

/** 模型选择器 key 校验：`*` 仅允许尾字符；必须含 `/` 且不以 `/` 开头/结尾 */
function checkModelThresholdKey(key: string): string | undefined {
  const star = key.indexOf('*');
  if (star !== -1 && star !== key.length - 1) {
    return '`*` is only allowed as the last character';
  }
  const slash = key.indexOf('/');
  if (slash <= 0 || slash === key.length - 1) {
    return 'expected `provider/model-id` or a `provider/…*` prefix';
  }
  return undefined;
}

/**
 * 校验模型阈值映射：key 为精确 provider/model-id 或以 * 结尾前缀。
 * @param value 原始映射
 * @returns 键 → 阈值对（允许 f 固定触发）
 */
export function validateModelCompactionThresholds(value: unknown): Record<string, CompactionThresholdPair> {
  assertThresholdMapValue(value, 'compaction.modelThresholds', 'model selector');
  const thresholds: Record<string, CompactionThresholdPair> = {};
  if (typeof value !== 'object' || value === null) {
    return thresholds;
  }
  for (const [key, entry] of Object.entries(value)) {
    const keyError = checkModelThresholdKey(key);
    if (keyError) {
      throw new Error(`Invalid compaction.modelThresholds key "${key}": ${keyError}`);
    }
    if (entry === null) {
      continue;
    }
    const threshold = parseThresholdEntry(entry, true);
    if (!threshold) {
      throw new Error(
        `Invalid compaction.modelThresholds.${key}: expected a positive integer token count (e.g. 90000), a fixed trigger (e.g. "f90000") or a percentage in (0, 100] (e.g. "80%"), got ${String(entry)}`,
      );
    }
    thresholds[key] = threshold;
  }
  return thresholds;
}

/** 模型阈值匹配结果（命中键 + 阈值对） */
export interface ModelCompactionThresholdMatch {
  /** 命中键（精确 id 或最长 * 前缀） */
  key: string;
  /** 命中阈值对 */
  threshold: CompactionThresholdPair;
}

/**
 * 取治理该模型的阈值条目：精确 provider/model-id 优先，其次最长 * 结尾前缀。
 * @param raw 阈值映射（未校验形状时返回 undefined 条目）
 * @param model 模型标识（provider + id）
 */
export function matchModelCompactionThreshold(
  raw: unknown,
  model: { provider: string; id: string },
): ModelCompactionThresholdMatch | undefined {
  const thresholds = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const selector = `${model.provider}/${model.id}`;
  if (Object.hasOwn(thresholds, selector)) {
    const threshold = parseThresholdEntry(thresholds[selector], true);
    return threshold ? { key: selector, threshold } : undefined;
  }
  let best: ModelCompactionThresholdMatch | undefined;
  for (const key of Object.keys(thresholds)) {
    if (!key.endsWith('*') || !selector.startsWith(key.slice(0, -1))) {
      continue;
    }
    const threshold = parseThresholdEntry(thresholds[key], true);
    if (!threshold) {
      continue;
    }
    if (!best || key.length > best.key.length) {
      best = { key, threshold };
    }
  }
  return best;
}

/** 持久化阈值条目解析（模型条目，允许 f 前缀） */
export function parseModelCompactionEntry(entry: unknown): CompactionThresholdPair | undefined {
  return parseThresholdEntry(entry, true);
}

/**
 * 将阈值对应用到配置：非 fixed 的 token 条目是所配置策略缩放的基准（baseWindowTokens
 * 窗口替身）并清全局固定阈值；fixed 条目为精确触发；百分比条目替换双字段。
 * @param settings 原配置
 * @param threshold 阈值对
 * @returns 应用后的新配置（不改正入参）
 */
export function applyCompactionThresholdPair<T extends CompactionSettings>(
  settings: T,
  threshold: CompactionThresholdPair,
): T {
  const { thresholdPercent, thresholdTokens, fixed } = threshold;
  return thresholdTokens > 0 && !fixed
    ? { ...settings, thresholdTokens: -1, baseWindowTokens: thresholdTokens }
    : { ...settings, thresholdPercent, thresholdTokens };
}

/**
 * 将治理该模型的阈值条目应用到配置；无模型或无命中条目时原样返回。
 * @param settings 原配置
 * @param raw 阈值映射
 * @param model 模型标识（可空）
 */
export function applyModelCompactionThreshold<T extends CompactionSettings>(
  settings: T,
  raw: unknown,
  model: { provider: string; id: string } | null | undefined,
): T {
  if (!model) {
    return settings;
  }
  const match = matchModelCompactionThreshold(raw, model);
  if (!match) {
    return settings;
  }
  return applyCompactionThresholdPair(settings, match.threshold);
}

/** token 输入形态（可选 f 前缀 + 数字 + 可选 k/m/b 后缀） */
const TOKEN_INPUT_PATTERN = /^(f)?(\d+)([kmb])?$/i;
/** k/m/b 后缀缩放表 */
const TOKEN_SUFFIX_SCALE: Record<string, number> = { k: 1_000, m: 1_000_000, b: 1_000_000_000 };

/**
 * 解析持久化压缩点位输入：带 k/m/b 后缀整数（90k）→ 数字基准；f 前缀（f400k）→ 固定触发串；
 * 百分比（80%）原样保留；空串 → null（重置）；其余抛错。
 * @param input 用户输入文本
 * @returns 持久化条目（数字/字符串/null）
 */
export function parseCompactionPointInput(input: string): number | string | null {
  const text = input.trim();
  if (text.length === 0) {
    return null;
  }
  if (text.endsWith('%')) {
    if (parseThresholdEntry(text, false)) {
      return text;
    }
    throw new Error(`Invalid compaction point "${text}": percentage must be in (0, 100]`);
  }
  const match = TOKEN_INPUT_PATTERN.exec(text);
  if (match) {
    const scale = match[3] ? TOKEN_SUFFIX_SCALE[match[3].toLowerCase()] : 1;
    const tokens = Number(match[2]) * scale;
    if (parseThresholdEntry(tokens, false)) {
      return match[1] ? `f${tokens}` : tokens;
    }
  }
  throw new Error(
    `Invalid compaction point "${text}": use a token count (90000, 90k, 1m), a fixed trigger (f400k) or a percentage (80%)`,
  );
}

/** token 数格式化（b/m/k 整除取最大可整除后缀，否则原值） */
function formatTokenCount(tokens: number): string {
  for (const suffix of ['b', 'm', 'k'] as const) {
    const scale = TOKEN_SUFFIX_SCALE[suffix];
    if (tokens % scale === 0) {
      return `${tokens / scale}${suffix}`;
    }
  }
  return String(tokens);
}

/**
 * 阈值对格式化为 parseCompactionPointInput 可读回的文本：`90k` / `f400k` / `123456` / `80%`。
 * @param threshold 阈值对
 * @returns 文本形态
 */
export function formatCompactionPointInput(threshold: CompactionThresholdPair): string {
  if (threshold.thresholdTokens > 0) {
    return `${threshold.fixed ? 'f' : ''}${formatTokenCount(threshold.thresholdTokens)}`;
  }
  return `${threshold.thresholdPercent}%`;
}

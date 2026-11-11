/**
 * compactionDividerCore — 压缩救援分隔线纯核心（WS-AC AC1）
 *
 * 职责：压缩发生时在消息流插入不可混淆的结构化分隔标记（含压缩前后 token 数），
 * 供渲染层以「细线 + 徽标」形态展示压缩点；重复压缩落在同一压缩边界时抑制重复分隔线
 * （紧邻等价分隔线按替换语义保留最新一条）。
 *
 * 零运行时依赖：不依赖会话存储与消息类型，入参输出均为纯数据，
 * 真实接线点在 chatRpc 的压缩落库臂（后续批次）。
 */

/** 分隔线条目类型标记（落库/回放识别用，与既有 kind 体系互斥不混淆） */
export const COMPACTION_DIVIDER_KIND = 'compaction_divider' as const;

/** 分隔线类型标记常量类型 */
export type CompactionDividerKind = typeof COMPACTION_DIVIDER_KIND;

/** 压缩级别（与压缩标记口径一致：LLM 摘要 / 丢最旧兜底） */
export type CompactionDividerLevel = 'summary' | 'fallback';

/** 压缩触发原因 */
export type CompactionDividerTrigger =
  | 'manual'
  | 'auto-post-turn'
  | 'threshold'
  | 'overflow'
  | 'idle';

/** 压缩方法值域（compacted 为未知方法或旧记录的回落值） */
export const COMPACTION_DIVIDER_METHODS = [
  'soft',
  'handoff',
  'snapcompact',
  'shake',
  'remote',
  'compacted',
] as const;

/** 压缩方法（分隔线标注用） */
export type CompactionDividerMethod = (typeof COMPACTION_DIVIDER_METHODS)[number];

/** 已知压缩方法集合（归一判定用） */
const COMPACTION_DIVIDER_METHOD_SET: ReadonlySet<string> = new Set(
  COMPACTION_DIVIDER_METHODS,
);

/** 判定值是否为已知压缩方法 */
export function isCompactionDividerMethod(
  value: unknown,
): value is CompactionDividerMethod {
  return typeof value === 'string' && COMPACTION_DIVIDER_METHOD_SET.has(value);
}

/** 归一压缩方法：未知或缺失值回落 compacted（旧记录兼容） */
export function normalizeCompactionDividerMethod(
  value: unknown,
): CompactionDividerMethod {
  return isCompactionDividerMethod(value) ? value : 'compacted';
}

/** 分隔线结构化数据（细线 + 徽标渲染数据源；前后 token 数为徽标展示字段） */
export interface CompactionDivider {
  /** 类型标记（分隔线识别键，回放时据此识别） */
  kind: CompactionDividerKind;
  /** 压缩级别 */
  level: CompactionDividerLevel;
  /** 压缩触发原因 */
  trigger: CompactionDividerTrigger;
  /** 压缩方法（可选；未知或旧记录回落 compacted） */
  method?: CompactionDividerMethod;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter: number;
  /** 估算释放的 token 数（钳非负；节省展示关闭时省略） */
  freedTokens?: number;
  /** 被压缩（替换为摘要）的消息条数 */
  compressedCount: number;
  /** 保留原文的最近消息条数 */
  keptCount: number;
  /** 压缩发生时间戳（毫秒） */
  at: number;
  /** 首个保留 entry id（压缩边界标识；可缺省） */
  firstKeptEntryId?: string;
}

/** 可构造分隔线的最小入参 */
export interface CompactionDividerInput {
  /** 压缩级别 */
  level: CompactionDividerLevel;
  /** 压缩触发原因 */
  trigger: CompactionDividerTrigger;
  /** 实际压缩方法（缺省回落 compacted） */
  method?: CompactionDividerMethod;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter: number;
  /** 被压缩消息条数 */
  compressedCount: number;
  /** 保留消息条数 */
  keptCount: number;
  /** 压缩发生时间戳（毫秒） */
  at: number;
  /** 首个保留 entry id（可缺省） */
  firstKeptEntryId?: string;
}

/** 可携带分隔线 meta 的消息最小形状（落库消息与测试替身共用） */
export interface CompactionDividerCarrier {
  /** 消息 id */
  id?: string;
  /** 消息角色 */
  role?: string;
  /** 正文 */
  content?: string;
  /** 附加元数据（调用方可按域自定义；null 与缺失同义） */
  meta?:
    | {
        compactionDivider?: CompactionDivider;
        [key: string]: unknown;
      }
    | null;
}

/** 钳非负整数（节省值账目口径：后值反超时记 0） */
function clampNonNegative(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.round(value));
}

/** 分隔线构建选项（AC5 展示开关透传） */
export interface CompactionDividerBuildOptions {
  /** 是否携带节省数字段（缺省 true；节省展示关闭时省略 freedTokens） */
  includeSavings?: boolean;
}

/**
 * 构造分隔线结构化数据：token 节省值按「前-后」推导并钳非负。
 * 结构含 kind 标记，回放与渲染层据 `kind === compaction_divider` 识别，不与普通消息混淆。
 * 节省展示关闭（includeSavings=false）时省略 freedTokens 数字段（账目与展示解耦，账目由节省核心照记）。
 */
export function buildCompactionDivider(
  input: CompactionDividerInput,
  options?: CompactionDividerBuildOptions,
): CompactionDivider {
  return {
    kind: COMPACTION_DIVIDER_KIND,
    level: input.level,
    trigger: input.trigger,
    method: normalizeCompactionDividerMethod(input.method),
    tokensBefore: input.tokensBefore,
    tokensAfter: input.tokensAfter,
    ...(options?.includeSavings !== false
      ? { freedTokens: clampNonNegative(input.tokensBefore - input.tokensAfter) }
      : {}),
    compressedCount: input.compressedCount,
    keptCount: input.keptCount,
    at: input.at,
    ...(input.firstKeptEntryId ? { firstKeptEntryId: input.firstKeptEntryId } : {}),
  };
}

/** 构造分隔线消息（role 恒为 user，与压缩摘要消息同约定；正文为可读兜底文案） */
export function buildCompactionDividerMessage(
  input: CompactionDividerInput,
  createId: (role: 'user' | 'assistant') => string,
  options?: CompactionDividerBuildOptions,
): CompactionDividerCarrier & { id: string; role: 'user'; content: string } {
  const divider = buildCompactionDivider(input, options);
  /** 可读兜底文案（渲染层优先读结构化 meta，正文仅无 meta 消费端兜底；节省关闭时不含节省数） */
  const content =
    options?.includeSavings !== false
      ? `已压缩 ${divider.compressedCount} 条历史消息，释放约 ${divider.freedTokens ?? 0} tokens`
      : `已压缩 ${divider.compressedCount} 条历史消息`;
  return {
    id: createId('assistant'),
    role: 'user',
    content,
    meta: { compactionDivider: divider },
  };
}

/**
 * 判定消息是否为分隔线消息（meta.compactionDivider.kind 严格匹配类型标记）。
 * 既有压缩卡（meta.compaction）与本分隔线互斥，不误判。
 */
export function isCompactionDividerMessage(
  message: CompactionDividerCarrier | undefined | null,
): boolean {
  const meta = message?.meta;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return false;
  }
  const divider = (meta as { compactionDivider?: unknown }).compactionDivider;
  if (!divider || typeof divider !== 'object' || Array.isArray(divider)) {
    return false;
  }
  return (divider as { kind?: unknown }).kind === COMPACTION_DIVIDER_KIND;
}

/**
 * 判定两条分隔线是否落在同一压缩边界：同首个保留 entry id 且同压缩前 token 数。
 * 同边界的再次压缩视为同压缩点（替换语义），不同边界视为新压缩点（各自保留）。
 */
export function isSameCompactionBoundary(
  a: CompactionDivider,
  b: CompactionDivider,
): boolean {
  return a.firstKeptEntryId === b.firstKeptEntryId && a.tokensBefore === b.tokensBefore;
}

/**
 * 重复分隔线抑制：紧邻（中间无真实消息）且同压缩边界的分隔线只保留最新一条。
 * 消息序列纯函数：不同压缩边界、中间隔有真实消息的分隔线全部保留；非分隔线原样通过。
 */
export function suppressDuplicateDividers<T extends CompactionDividerCarrier>(
  messages: readonly T[],
): T[] {
  const out: T[] = [];
  for (const message of messages) {
    /** 当前消息若为分隔线时的结构化数据 */
    const divider = isCompactionDividerMessage(message)
      ? (message.meta as { compactionDivider: CompactionDivider }).compactionDivider
      : undefined;
    if (divider) {
      /** 向前找最近一条分隔线（中间无真实消息时才构成「紧邻」） */
      let lastAdjacent: CompactionDivider | undefined;
      for (let i = out.length - 1; i >= 0; i -= 1) {
        const candidate = out[i];
        if (isCompactionDividerMessage(candidate)) {
          lastAdjacent = (candidate.meta as { compactionDivider: CompactionDivider }).compactionDivider;
          break;
        }
        // info 非分隔线消息隔开：不再紧邻，停止回溯
        break;
      }
      if (
        lastAdjacent &&
        isSameCompactionBoundary(lastAdjacent, divider)
      ) {
        // info 同边界紧邻：替换为最新一条（保留新分隔线数据，旧条目不输出）
        out.pop();
        out.push(message);
        continue;
      }
    }
    out.push(message);
  }
  return out;
}

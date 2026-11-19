/**
 * midTurnCompactionCore — 轮内压缩选段纯核心（洋葱圈 Core 层）
 *
 * 职责：在轮内（工具循环中）上下文越过摘要档时，挑选「可安全转写为摘要」的
 * 历史片段。切点规则按「完整对话组摘要」执行：
 * - 只允许在 user / assistant 消息处切分，**绝不在 tool 结果处切分**
 *   （tool 结果必须紧跟其 tool-call，否则发送视图出现孤儿结果）；
 * - 优先在 user 边界（轮次起点）切分；工具密集的单轮历史没有可选 user 边界时，
 *   回落到 assistant 边界——此时该 assistant 及其后的 tool 结果整组进入保留尾部，
 *   配对依然完整；
 * - 摘要段从最早的用户消息开始，保证段内工具调用与其结果成组，不留半组。
 */

/** 压缩时保留的最近消息条数（不参与摘要） */
export const MID_TURN_COMPACT_KEEP_RECENT = 8;

/** 触发摘要的最小字符数（低于该值收益不足，不做压缩） */
export const MID_TURN_COMPACT_MIN_CHARS = 2_000;

/** 可作为摘要段起点的角色（轮次边界） */
const SEGMENT_START_ROLES: ReadonlySet<MidTurnMessageView['role']> = new Set(['user']);

/** 可作为切点的角色（tool/system 永不作为切点） */
const CUT_ROLES: ReadonlySet<MidTurnMessageView['role']> = new Set(['user', 'assistant']);

/** 消息视图（供选段判定） */
export interface MidTurnMessageView {
  /** 消息角色 */
  role: 'user' | 'assistant' | 'tool' | 'system';
  /** 文本长度（字符；工具密集段应含 tool-call/tool-result 序列化后的文本量） */
  textLength: number;
  /**
   * 助手消息是否含工具调用
   *
   * 保留字段仅用于诊断：摘要输入已序列化 tool-call / tool-result 文本，
   * 含工具调用的助手消息不再因此被排除在摘要段之外。
   */
  hasToolCall?: boolean;
}

/**
 * 轮内压缩产物摘要判定：只接受完整摘要产物（lastSummary）。
 * 摘要生成已拒绝长度截断，此处缺失即代表失败/无产物；禁止用原始条目拼接冒充摘要，
 * 否则截断文本会随账本记录落库并污染后续上下文。
 */
export function resolveMidTurnCompactionSummary(
  lastSummary: string | undefined,
): string | null {
  if (typeof lastSummary !== 'string') {
    return null;
  }
  const trimmed = lastSummary.trim();
  return trimmed.length > 0 ? lastSummary : null;
}

/** 选段结果 */
export interface MidTurnCompactionSelection {
  /** 起始下标（含） */
  startIndex: number;
  /** 结束下标（含） */
  endIndex: number;
  /** 片段字符总量 */
  charCount: number;
  /** 切点角色（首个保留消息的角色；user 为轮次边界，assistant 为单轮回落） */
  boundary: 'user' | 'assistant';
}

/**
 * 扫描可选切点：从新到旧找第一个满足「尾部不少于 keepRecent 条、段内字符达标」的切点
 *
 * @param input 选段输入
 * @returns 选段结果；无满足条件的切点返回 null
 */
function pickCutPoint(input: {
  messages: readonly MidTurnMessageView[];
  prefixChars: readonly number[];
  startIndex: number;
  keepLimit: number;
  minChars: number;
  roles: ReadonlySet<MidTurnMessageView['role']>;
}): MidTurnCompactionSelection | null {
  const { messages, prefixChars, startIndex, keepLimit, minChars, roles } = input;
  // info 从新到旧扫描：第一个满足条件的切点即「释放最多且仍保留 keepRecent 条尾部」的位置
  for (let cutIndex = keepLimit - 1; cutIndex > startIndex; cutIndex -= 1) {
    const role = messages[cutIndex].role;
    if (!roles.has(role)) {
      continue;
    }
    const charCount = prefixChars[cutIndex] - prefixChars[startIndex];
    if (charCount < minChars) {
      continue;
    }
    return {
      startIndex,
      endIndex: cutIndex - 1,
      charCount,
      boundary: role === 'assistant' ? 'assistant' : 'user',
    };
  }
  return null;
}

/**
 * 选取可安全摘要的历史片段
 *
 * 切分顺序：先试 user 边界（轮次起点，语义最干净），再回落 assistant 边界
 * （工具密集的单个长轮次没有可选 user 边界时的唯一出路，且不会产生孤儿 tool 结果）。
 * 最近 keepRecent 条消息不参与摘要；段内字符量不足最小阈值时不压缩。
 *
 * @param messages 消息视图序列（与发送视图同序）
 * @param opts 保留条数与最小字符数覆盖
 * @returns 选段结果；找不到安全切点返回 null
 */
export function selectMidTurnCompactionRange(
  messages: readonly MidTurnMessageView[],
  opts?: { keepRecent?: number; minChars?: number },
): MidTurnCompactionSelection | null {
  const keepRecent = opts?.keepRecent ?? MID_TURN_COMPACT_KEEP_RECENT;
  const minChars = opts?.minChars ?? MID_TURN_COMPACT_MIN_CHARS;
  const length = messages.length;
  const keepLimit = length - keepRecent;
  // info 尾部保留区吃满整个序列时没有可摘要前缀
  if (keepLimit <= 0) {
    return null;
  }
  // info 摘要段起点必须落在用户消息上：整段为完整对话组，不会把 tool 结果与其调用拆开
  let startIndex = -1;
  for (let index = 0; index < keepLimit; index += 1) {
    if (SEGMENT_START_ROLES.has(messages[index].role)) {
      startIndex = index;
      break;
    }
  }
  if (startIndex < 0) {
    return null;
  }
  // info 前缀字符和：区间求和降为 O(1)，400+ 条历史选段仍为单次线性扫描
  const prefixChars = new Array<number>(length + 1).fill(0);
  for (let index = 0; index < length; index += 1) {
    const textLength = messages[index].textLength;
    prefixChars[index + 1] =
      prefixChars[index] + (Number.isFinite(textLength) && textLength > 0 ? textLength : 0);
  }
  const common = { messages, prefixChars, startIndex, keepLimit, minChars };
  // info 优先用户边界；单轮工具密集历史没有可用用户边界时回落 assistant 边界
  return (
    pickCutPoint({ ...common, roles: SEGMENT_START_ROLES }) ??
    pickCutPoint({ ...common, roles: CUT_ROLES })
  );
}

/**
 * thinkingLoopCore — 思考死循环检测的共享原语与合成结果。
 *
 * Gemini / DeepSeek / Grok 等模型偶发退化推理环：反复重述同一段意图、措辞轻微漂移，
 * 耗尽输出预算却不调用工具、不给出答案。runaway 非逐字节相同，仅靠后缀重复检测会漏判。
 * 本文件提供精确后缀环（Z-array，含标点/空白环，数字串豁免）、归一化 / 指纹相似度
 * 原语，以及命中后合成的空内容 error 报告；有状态检测器见 thinkingLoopDetectorCore。
 */

/** 守卫错误消息固定前缀（供测试断言） */
export const THINKING_LOOP_ERROR_MARKER = 'Thinking loop detected';

// info 精确后缀环：滚动尾部窗口 / 最长候选单元 / 扫描步长
const EXACT_TAIL_WINDOW = 4096;
const EXACT_MAX_UNIT = 1024;
const EXACT_CHECK_STRIDE = 128;
// info 短环需覆盖的最小重复字符数与重复次数
const EXACT_SHORT_MAX_UNIT = 60;
const EXACT_SHORT_MIN_REPEATED_CHARS = 180;
const EXACT_LONG_MIN_REPEATED_CHARS = 1024;
// info 标点环阈值：与长环同级（1KB）——分隔线、表格线、省略号远达不到，退化输出瞬间超过
const EXACT_PUNCTUATION_MIN_REPEATED_CHARS = EXACT_LONG_MIN_REPEATED_CHARS;

/**
 * 环判定档位：正文通道关闭短环灵敏度（合法重复结构多，防误杀），
 * 思考通道缺省全灵敏度。
 */
export interface ThinkingLoopProfile {
  /** 是否保留短环灵敏度（≤60 字符单元 4 次重复 / 180 字符），缺省启用 */
  shortCycle?: boolean;
}

/** 归一化段落长度下限（过短段忽略：裸标题不应触发） */
export const SEGMENT_MIN_NORM_CHARS = 60;
/** 段落字符上限（强制切分墙式文本） */
export const SEGMENT_CHAR_CAP = 700;
/** 近重复段落的 word-trigram Jaccard 阈值 */
export const SEGMENT_SIMILARITY = 0.8;
/** 判断可复用的滚动尾部窗口 */
export const THINKING_TAIL_WINDOW = EXACT_TAIL_WINDOW;
/** 精确扫描步长（大增量立即扫描） */
export const THINKING_CHECK_STRIDE = EXACT_CHECK_STRIDE;

// info 归一化：小写、展开行内代码、剔除非字母数字、丢弃纯数字 token
export function normalizeSegment(segment: string): string {
  return segment
    .toLowerCase()
    .replace(/`([^`]*)`/g, ' $1 ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((token) => /[a-z]/.test(token))
    .join(' ')
    .trim();
}

// info word-trigram shingle 集合
export function trigramShingles(normalized: string): Set<string> {
  const words = normalized.split(' ').filter(Boolean);
  if (words.length < 3) return new Set(words.length > 0 ? [words.join(' ')] : []);
  const shingles = new Set<string>();
  for (let i = 0; i + 3 <= words.length; i++) {
    shingles.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  }
  return shingles;
}

// info 集合 Jaccard 相似度
export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  let intersection = 0;
  for (const x of small) {
    if (large.has(x)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

// info 精确后缀环扫描缓冲（同步调用，单缓冲够用）
const exactZ = new Uint16Array(EXACT_MAX_UNIT + 1);

/**
 * 在文本后缀检测精确环：反转尾部 Z-array 线性求出所有后缀周期。
 * 含字母/emoji 的单元按档位阈值判定；纯数字/空白单元永不拦截（缩进、零填充、
 * 数字串属正常输出）；仅标点/空白单元须达长环字符量级——1KB 同一标点环即退化，
 * 省略号、分隔线等正常标点远达不到。
 */
export function detectExactSuffixCycle(
  text: string,
  profile?: ThinkingLoopProfile,
): [unit: string, count: number] | null {
  const n = text.length;
  if (n < EXACT_SHORT_MIN_REPEATED_CHARS) return null;
  const last = n - 1;
  const maxUnit = Math.min(EXACT_MAX_UNIT, Math.floor(n / 3));
  const shortCycle = profile?.shortCycle !== false;
  const z = exactZ;
  let left = 0;
  let right = 0;
  for (let i = 1; i <= maxUnit; i++) {
    let zi = i <= right ? Math.min(right - i + 1, z[i - left]) : 0;
    while (i + zi < n && text.charCodeAt(last - zi) === text.charCodeAt(last - i - zi)) zi++;
    z[i] = zi;
    if (i + zi - 1 > right) {
      left = i;
      right = i + zi - 1;
    }
  }
  for (let len = 2; len <= maxUnit; len++) {
    const count = 1 + Math.floor(z[len] / len);
    // info 短环保留 180 字符 / 4 次重复灵敏度；长环与关闭短环灵敏度时要求 3 次重复且 1024 重复字符
    const shortUnit = shortCycle && len <= EXACT_SHORT_MAX_UNIT;
    const minCount = shortUnit ? 4 : 3;
    if (count < minCount) continue;
    const unit = text.slice(-len);
    // info 跨行短环按长环字符量级判定：摘要态整行状态重复属正常节律
    const minChars =
      shortUnit && !unit.includes('\n') ? EXACT_SHORT_MIN_REPEATED_CHARS : EXACT_LONG_MIN_REPEATED_CHARS;
    if (/\p{L}|\p{Extended_Pictographic}/u.test(unit)) {
      if (len * count >= minChars) return [unit, count];
      continue;
    }
    // info 数字/空白单元永不拦截，避免误杀正常数字输出
    if (/^[\p{N}\s]*$/u.test(unit)) continue;
    // info 无字母/emoji 的标点环须达长环字符量级
    if (len * count >= EXACT_PUNCTUATION_MIN_REPEATED_CHARS) return [unit, count];
  }
  return null;
}

/** 命中的思考环终态报告（合成 error 消息的最小形状） */
export interface ThinkingLoopErrorReport {
  errorMessage: string;
  stopReason: 'error';
  content: readonly [];
}

/**
 * 合成思考环 error 报告：空内容（禁止把失败尝试持久化/回放），
 * errorMessage 含 "stream stall" 使分类器按瞬态错误重试。
 */
export function buildThinkingLoopError(detail: string): ThinkingLoopErrorReport {
  return {
    stopReason: 'error',
    content: [],
    errorMessage: `${THINKING_LOOP_ERROR_MARKER}: the model repeated near-identical content (${detail}). Treating as a stream stall and retrying.`,
  };
}

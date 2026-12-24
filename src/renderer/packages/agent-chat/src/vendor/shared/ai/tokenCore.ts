/**
 * tokenCore — 主进程与渲染层共享的 token 估算与截断核心
 *
 * 口径统一：CJK 表意/假名/谚文按 1 token/字，其余字符按 4 字符 1 token 折算并向上取整。
 * 此前主进程、渲染层各自维护一份 CJK 判定与折算，长中文文本上口径最多相差 4 倍；
 * 本模块作为唯一实现，避免两端估算分叉。
 *
 * 仅依赖标准 JS（无 Node/renderer 运行时依赖），可同时被主进程与渲染层引用。
 */

/** CJK 码点区间（扩展 A/统一表意/兼容表意/假名/谚文/扩展 B），命中即计 1 token */
const CJK_CODE_POINT_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x4e00, 0x9fff],
  [0x3400, 0x4dbf],
  [0xf900, 0xfaff],
  [0x3040, 0x30ff],
  [0xac00, 0xd7af],
  [0x20000, 0x2a6df],
];

/** 纯 ASCII 文本快速判定（无需组合标记/NFC 保护） */
/** ASCII 快路径判定：全部码点不超过 0x7f 时无需组合标记保护 */
function isAsciiOnly(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) > 0x7f) {
      return false;
    }
  }
  return true;
}

/** Unicode 组合标记（M 类）：截断时不得留下孤立基字 */
const COMBINING_MARK_PATTERN = /^\p{M}$/u;

/** 拉丁词字符（含常见带音标字母），用于整词边界回退 */
const LATIN_WORD_UNIT_PATTERN = /[A-Za-z0-9_\u00c0-\u024f]/;

/** CJK 字符统计结果 */
export interface CjkCharStats {
  /** 文本总长（UTF-16 码元数） */
  chars: number;
  /** CJK 字符数（按码点计） */
  cjk: number;
}

/** 判定码点是否属于 CJK 计 1 token 区段 */
export function isCjkCodePoint(codePoint: number): boolean {
  for (const [start, end] of CJK_CODE_POINT_RANGES) {
    if (codePoint >= start && codePoint <= end) {
      return true;
    }
  }
  return false;
}

/** 统计文本中 CJK 字符数（按码点遍历，兼容扩展 B 代理对） */
export function countCjkChars(text: string): number {
  if (!text) {
    return 0;
  }
  let cjk = 0;
  for (const char of text) {
    if (isCjkCodePoint(char.codePointAt(0) ?? 0)) {
      cjk += 1;
    }
  }
  return cjk;
}

/**
 * CJK 统计口径折算 token：CJK 1 token/字，其余按 4 字符 1 token 向上取整。
 * @param stats 文本长度与 CJK 字符数
 * @returns 估算 token 数
 */
export function estimateTokensFromCjkStats(stats: CjkCharStats): number {
  const chars = Math.max(0, Math.floor(stats.chars));
  const cjk = Math.min(chars, Math.max(0, Math.floor(stats.cjk)));
  return cjk + Math.ceil((chars - cjk) / 4);
}

/**
 * 文本 token 估算（共享唯一口径）。
 * @param text 待计文本
 * @returns 估算 token 数
 */
export function estimateTextTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return estimateTokensFromCjkStats({ chars: text.length, cjk: countCjkChars(text) });
}

/** 回退一个完整码点的起点（避免劈开代理对） */
function previousCodePointStart(text: string, index: number): number {
  if (index <= 0) {
    return 0;
  }
  const last = text.charCodeAt(index - 1);
  if (last >= 0xdc00 && last <= 0xdfff && index >= 2) {
    const high = text.charCodeAt(index - 2);
    if (high >= 0xd800 && high <= 0xdbff) {
      return index - 2;
    }
  }
  return index - 1;
}

/** 组合标记保护：截断点落在组合标记前时，回退排除其基字，避免孤立基字 */
function backOffCombiningMark(text: string, cut: number): number {
  let index = cut;
  while (index > 0 && index < text.length) {
    const codePoint = text.codePointAt(index);
    if (codePoint === undefined || !COMBINING_MARK_PATTERN.test(String.fromCodePoint(codePoint))) {
      break;
    }
    index = previousCodePointStart(text, index);
  }
  return index;
}

/** 整词保护：截断点落在拉丁词中间时回退到词首（整词过长则保留当前切点） */
function backOffWordBoundary(text: string, cut: number): number {
  if (cut <= 0 || cut >= text.length) {
    return cut;
  }
  const previous = text.charAt(cut - 1);
  const next = text.charAt(cut);
  if (!LATIN_WORD_UNIT_PATTERN.test(previous) || !LATIN_WORD_UNIT_PATTERN.test(next)) {
    return cut;
  }
  let wordStart = cut;
  while (wordStart > 0 && LATIN_WORD_UNIT_PATTERN.test(text.charAt(wordStart - 1))) {
    wordStart -= 1;
  }
  // info 单词本身超出预算（回退到 0）时不再回退，保留预算内的部分切点
  return wordStart > 0 ? wordStart : cut;
}

/**
 * 按 token 预算截断文本：保留预算内最长前缀，保持整词、不劈开代理对、不孤立组合标记。
 * ASCII 文本走快速路径跳过 NFC/组合标记保护。
 * @param text 待截断文本
 * @param maxTokens token 预算（非正/非法返回空串）
 * @returns 截断后的文本（未超预算时原样返回）
 */
export function truncateToTokens(text: string, maxTokens: number): string {
  if (!text || !Number.isFinite(maxTokens) || maxTokens <= 0) {
    return '';
  }
  const budget = Math.floor(maxTokens);
  if (budget <= 0) {
    return '';
  }
  const length = text.length;
  let cut = 0;
  let cjk = 0;
  let units = 0;
  let index = 0;
  let exceeded = false;
  // info 单遍扫描：按码点推进，累计到预算外即停（token 折算与 estimateTextTokens 同口径）
  while (index < length) {
    const codePoint = text.codePointAt(index) ?? 0;
    const step = codePoint > 0xffff ? 2 : 1;
    const nextCjk = cjk + (isCjkCodePoint(codePoint) ? 1 : 0);
    const nextUnits = units + step;
    const nextTokens = nextCjk + Math.ceil((nextUnits - nextCjk) / 4);
    if (nextTokens > budget) {
      exceeded = true;
      break;
    }
    cjk = nextCjk;
    units = nextUnits;
    index += step;
    cut = index;
  }
  if (!exceeded) {
    return text;
  }
  if (cut <= 0) {
    return '';
  }
  // info NFC 快路径：纯 ASCII 无组合标记，跳过回退保护
  if (!isAsciiOnly(text)) {
    cut = backOffCombiningMark(text, cut);
  }
  cut = backOffWordBoundary(text, cut);
  return cut > 0 ? text.slice(0, cut) : '';
}

/**
 * conventionalNormalizeCore — 提交信息归一化纯核心（洋葱圈 Core 层）
 * ：对提交信息做 Unicode 折叠、摘要去尾标点、正文句式规整与 details token
 * 预算裁剪；不做英文时态转换，中文语义保持原样，供生成与校验路径复用。
 */

import type { ParsedCommitMessage } from './conventionalCommitCore';

/** 箭头符号折叠表 */
const ARROW_FOLD: Record<string, string> = {
  '→': '->',
  '←': '<-',
  '↑': '^',
  '↓': 'v',
  '⇒': '=>',
  '⇐': '<=',
  '↔': '<->',
};

/** 分数符号折叠表（兼容未被 NFKC 覆盖的写法） */
const FRACTION_FOLD: Record<string, string> = {
  '½': '1/2',
  '⅓': '1/3',
  '⅔': '2/3',
  '¼': '1/4',
  '¾': '3/4',
  '⅕': '1/5',
  '⅖': '2/5',
  '⅗': '3/5',
  '⅘': '4/5',
  '⅙': '1/6',
  '⅚': '5/6',
  '⅛': '1/8',
  '⅜': '3/8',
  '⅝': '5/8',
  '⅞': '7/8',
};

/** 尾部标点集合 */
const TRAILING_PUNCTUATION_RE = /[。．.！!？?；;，,、：:]+$/;

/** 正文行首项目符号 */
const BULLET_PREFIX_RE = /^\s*(?:[-*•·]|\d+[.)])\s+/;

/** 句末标点 */
const SENTENCE_END_RE = /[。．.！!？?]$/;

/** CJK/韩文字符判定 */
const CJK_CHAR_RE = /[\u3000-\u9fff\uac00-\ud7af\uf900-\ufaff]/;

/** 零宽与不间断空白字符 */
const INVISIBLE_RE = /[\u200b-\u200f\u2028\u2029\ufeff]/g;

/** details 裁剪选项 */
export interface CommitDetailsBudgetOptions {
  /** token 预算上限 */
  maxTokens: number;
  /** 高优先级关键词（命中即优先保留） */
  priorityKeywords?: readonly string[];
}

/** details 裁剪结果 */
export interface CommitDetailsBudgetResult {
  /** 预算内保留的明细（保持原始顺序） */
  kept: string[];
  /** 因超预算被裁掉的明细 */
  dropped: string[];
  /** 保留明细消耗的 token 数 */
  usedTokens: number;
}

/** 默认高优先级关键词：破坏性变更、安全与性能明细优先保留 */
const DEFAULT_DETAILS_PRIORITY: readonly string[] = [
  'breaking',
  'BREAKING',
  'security',
  '安全',
  'perf',
  '性能',
  'deprecat',
];

/** 折叠文本中的全角字符、箭头、分数与异常空白 */
export function foldCommitUnicode(text: string): string {
  const folded = text.normalize('NFKC');
  let output = '';
  for (const char of folded) {
    output += ARROW_FOLD[char] ?? FRACTION_FOLD[char] ?? char;
  }
  return output
    .replace(INVISIBLE_RE, '')
    .replace(/\u00a0/g, ' ')
    .replace(/\u2044/g, '/')
    .replace(/[ \t\f\v]+/g, ' ')
    .trim();
}

/** 估算文本 token 数：CJK 每字一个，其它字符按四字符一个折算 */
export function estimateCommitTokens(text: string): number {
  let cjkCount = 0;
  let otherCount = 0;
  for (const char of text) {
    if (CJK_CHAR_RE.test(char)) {
      cjkCount += 1;
    } else {
      otherCount += 1;
    }
  }
  return cjkCount + Math.ceil(otherCount / 4);
}

/** 归一化摘要：折叠 Unicode、合并空白并去掉尾部标点 */
export function normalizeCommitSummary(summary: string): string {
  return foldCommitUnicode(summary)
    .replace(/\s+/g, ' ')
    .replace(TRAILING_PUNCTUATION_RE, '')
    .trim();
}

/** 归一化正文：去项目符号、合并空行、首字母大写并补齐句末标点 */
export function normalizeCommitBody(body: string): string {
  const folded = foldCommitUnicode(body);
  const lines = folded
    .split(/\r?\n/)
    .map((line) => line.replace(BULLET_PREFIX_RE, '').trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    return '';
  }
  let text = lines.join(' ');
  const first = text.charAt(0);
  if (/[a-z]/.test(first)) {
    text = first.toUpperCase() + text.slice(1);
  }
  if (!SENTENCE_END_RE.test(text)) {
    text += CJK_CHAR_RE.test(text) ? '。' : '.';
  }
  return text;
}

/** 按 token 预算裁剪 details：高优先级明细先占预算，其余按原顺序填充 */
export function capCommitDetails(
  details: readonly string[],
  options: CommitDetailsBudgetOptions,
): CommitDetailsBudgetResult {
  const priorityKeywords = options.priorityKeywords ?? DEFAULT_DETAILS_PRIORITY;
  const maxTokens = Math.max(0, options.maxTokens);
  const normalized = details
    .map((detail, index) => ({ detail: foldCommitUnicode(detail), index }))
    .filter((item) => item.detail.length > 0);
  const ranked = normalized
    .map((item) => ({
      ...item,
      priority: priorityKeywords.some((keyword) => item.detail.includes(keyword)) ? 1 : 0,
      tokens: estimateCommitTokens(item.detail),
    }))
    .sort((left, right) => right.priority - left.priority || left.index - right.index);
  const keptIndexes = new Set<number>();
  let usedTokens = 0;
  for (const item of ranked) {
    if (usedTokens + item.tokens > maxTokens) {
      continue;
    }
    keptIndexes.add(item.index);
    usedTokens += item.tokens;
  }
  return {
    kept: normalized
      .filter((item) => keptIndexes.has(item.index))
      .map((item) => item.detail),
    dropped: normalized
      .filter((item) => !keptIndexes.has(item.index))
      .map((item) => item.detail),
    usedTokens,
  };
}

/** 归一化解析结果：仅收敛摘要与 scope，保持 ParsedCommitMessage 结构 */
export function normalizeParsedCommit(
  parsed: ParsedCommitMessage,
): ParsedCommitMessage {
  const description =
    normalizeCommitSummary(parsed.description) || parsed.description.trim();
  const scope = parsed.scope ? foldCommitUnicode(parsed.scope) : '';
  return {
    type: parsed.type,
    ...(scope ? { scope } : {}),
    description,
  };
}

/**
 * sharpshooterExtractRulesCore — Sharpshooter 文本切分与规则分类
 *
 * 维护四类记忆的关键词规则，并把原始文本切成可抽取的独立语句。
 */

import type { SharpshooterMemoryKind } from './sharpshooterMemoryTypes';

/** 抽取规则 */
export interface SharpshooterExtractRule {
  /** 命中类别 */
  kind: SharpshooterMemoryKind;
  /** 标签 */
  tag: string;
  /** 基础置信度 */
  confidence: number;
  /** 关键词模式 */
  patterns: readonly RegExp[];
}

/** 抽取分类结论 */
export interface SharpshooterExtractClassification {
  /** 命中类别 */
  kind: SharpshooterMemoryKind;
  /** 基础置信度 */
  confidence: number;
  /** 标签 */
  tag: string;
}

/** 单条正文最少非空白字符 */
export const SHARPSHOOTER_MIN_UNIT_CHARACTERS = 4;

/** 抽取规则表（按优先级排列） */
const EXTRACT_RULES: readonly SharpshooterExtractRule[] = [
  {
    kind: 'constraint',
    tag: 'mandatory',
    confidence: 0.92,
    patterns: [
      /(?:必须|务必|一定要|只能|仅能|禁止|不得|不允许|不可以|不能|不要|切勿|严禁)/,
      /\b(?:must(?:\s+not)?|never|shall\s+not|do\s+not|don't|required|forbidden|prohibited|only)\b/i,
    ],
  },
  {
    kind: 'decision',
    tag: 'choice',
    confidence: 0.86,
    patterns: [
      /(?:决定|确定采用|采用|选用|选择|改用|切换|统一使用|约定|敲定|拍板|最终(?:使用|采用))/,
      /\b(?:decided|decide|adopted|adopt|chose|choose|switched|switch|settled|agreed|opted|going\s+with|we\s+will)\b/i,
    ],
  },
  {
    kind: 'preference',
    tag: 'preference',
    confidence: 0.8,
    patterns: [
      /(?:更喜欢|喜欢|偏好|倾向|习惯|希望|优先|更愿意|倾向于)/,
      /\b(?:prefer|prefers|preferred|like|likes|favor|favour|always|usually|rather)\b/i,
    ],
  },
  {
    kind: 'fact',
    tag: 'context',
    confidence: 0.62,
    patterns: [
      /(?:使用|基于|依赖|位于|支持|包含|运行在|版本(?:为|是)?)/,
      /\b(?:uses?|used|based\s+on|depends?\s+on|supports?|located|runs?\s+on|contains?|version)\b/i,
    ],
  },
];

/** 清理单行文本 */
function sanitizeUnit(raw: string): string {
  return raw
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/[*`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 统计非空白字符数 */
function countCharacters(value: string): number {
  /** 非空白字符数 */
  let count = 0;
  for (const char of value) {
    if (!/\s/.test(char)) {
      count += 1;
    }
  }
  return count;
}

/** 拆分文本为候选语句（跳过代码围栏、表格与链接） */
export function splitSharpshooterTextUnits(text: string, maxTextLength: number): string[] {
  /** 统一换行的文本 */
  const normalized = text.replace(/\r\n?/g, '\n').replace(/[\u2028\u2029]/g, '\n');
  /** 收集到的语句 */
  const units: string[] = [];
  /** 是否处于代码围栏内 */
  let inFence = false;
  for (const rawLine of normalized.split('\n')) {
    /** 去列表前缀后的行 */
    const line = rawLine.replace(/^\s*(?:[-*+>]+|\d+[.)])\s*/, '').trim();
    if (/^```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || line.length === 0) {
      continue;
    }
    if (/^\|?[\s:|-]+\|?$/.test(line) || /^https?:\/\//i.test(line)) {
      continue;
    }
    for (const rawPiece of line.split(/[。！？!?；;]+/)) {
      /** 清理并截断后的语句 */
      const piece = sanitizeUnit(rawPiece).slice(0, maxTextLength);
      if (countCharacters(piece) < SHARPSHOOTER_MIN_UNIT_CHARACTERS) {
        continue;
      }
      units.push(piece);
    }
  }
  return units;
}

/** 匹配首条规则并分类 */
export function classifySharpshooterUnit(
  unit: string,
  minConfidence: number,
): SharpshooterExtractClassification | null {
  /** 命中的首条规则 */
  const rule = EXTRACT_RULES.find((item) => item.patterns.some((pattern) => pattern.test(unit)));
  if (!rule || rule.confidence < minConfidence) {
    return null;
  }
  return { kind: rule.kind, confidence: rule.confidence, tag: rule.tag };
}

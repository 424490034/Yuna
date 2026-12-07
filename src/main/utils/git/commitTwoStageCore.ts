/**
 * commitTwoStageCore — 两段式提交信息生成纯核心（洋葱圈 Core 层）
 * ：第一段根据证据（diff 或 map 观测）判定 type/scope 并抽取明细，
 * 第二段依据类型与明细合成一行中文摘要；提示词构建与响应解析均在此完成，
 * 模型输出被宽松解析，兼容直接输出整行 `type(scope): description` 的情形。
 */

import { truncateCommitCodePointsOrThrow } from './commitCodePointCore';
import {
  COMMIT_TYPE_GUIDE,
  parseCommitMessageResponse,
  type ConventionalCommitType,
} from './conventionalCommitCore';

/** 分类阶段 system 提示词（只做归类与明细，不产出最终提交信息） */
export const COMMIT_CLASSIFICATION_SYSTEM = [
  '你是资深发布工程师，负责把一次改动归类为 conventional commit。',
  '只依据提供的证据、统计与 scope 候选，保守判断，不臆测意图或影响。',
  '输出类型、scope 与 0-6 条明细，不要输出最终提交信息。',
].join('\n');

/** 摘要字符上限（中文描述宜短，单独生成后再格式化） */
export const COMMIT_SUMMARY_MAX_CHARS = 50;

/** 分类结果 */
export interface CommitClassification {
  /** 主导类型 */
  type: ConventionalCommitType;
  /** 可选 scope */
  scope?: string;
  /** 明细列表 */
  details: string[];
}

/** 分类阶段输入 */
export interface CommitClassificationInput {
  /** 证据文本（小 diff 为原文，大 diff 为 map 观测） */
  evidence: string;
  /** diff 统计文本 */
  statText: string;
  /** scope 候选 */
  scopeCandidates: readonly string[];
}

/** 摘要阶段输入 */
export interface CommitSummaryInput {
  /** 已判定类型 */
  type: ConventionalCommitType;
  /** 可选 scope */
  scope?: string;
  /** 分类阶段明细 */
  details: readonly string[];
  /** diff 统计文本 */
  statText: string;
  /** 证据文本（用于补充明细不足时的上下文） */
  evidence: string;
}

/** scope 合法字符集 */
const SCOPE_RE = /^[a-z0-9][a-z0-9._/-]*$/;

/** 判定类型是否为合法 conventional 类型 */
function isCommitType(value: string): value is ConventionalCommitType {
  return Object.prototype.hasOwnProperty.call(COMMIT_TYPE_GUIDE, value);
}

/** 归一化 scope（none/非法返回空串） */
function normalizeScope(raw: string): string {
  const value = raw.trim().toLowerCase();
  const empty = value.length === 0 || value === 'none' || value === '无';
  if (empty || value === '(none)' || value === 'n/a') {
    return '';
  }
  const segments = value
    .split('/')
    .filter((segment) => segment.length > 0)
    .slice(0, 2);
  const joined = segments.join('/');
  return joined.length > 0 && SCOPE_RE.test(joined) ? joined : '';
}

/** 构建分类阶段提示词 */
export function buildClassificationPrompt(input: CommitClassificationInput): string {
  const types = (Object.entries(COMMIT_TYPE_GUIDE) as Array<[ConventionalCommitType, string]>)
    .map(([type, desc]) => `- ${type}: ${desc}`)
    .join('\n');
  const scopes = input.scopeCandidates.length > 0 ? input.scopeCandidates.join(', ') : '(none)';
  return [
    '<instructions>',
    '根据证据与统计，判断本次改动最主导的 conventional 类型、可选的 scope 与 0-6 条明细。',
    '- type 必须从下列七类中选择一个。',
    '- scope 仅在某一组件明显主导时给出，否则写 none；只允许小写字母、数字与 . _ - /，最多两段。',
    '- 明细使用过去式动词开头，每条 ≤120 字符，忽略导入/格式/纯注释类改动。',
    '</instructions>',
    '<types>',
    types,
    '</types>',
    '<scope_candidates>',
    scopes,
    '</scope_candidates>',
    '<diff_statistics>',
    input.statText,
    '</diff_statistics>',
    '<evidence>',
    input.evidence,
    '</evidence>',
    '<output_format>',
    'type: <one of seven>',
    'scope: <scope or none>',
    'details:',
    '- <detail>',
    '</output_format>',
  ].join('\n');
}

/** 解析分类响应（无法得到合法类型时回退提交行解析） */
export function parseClassificationResponse(text: string): CommitClassification | null {
  let type: ConventionalCommitType | null = null;
  let scopeRaw = '';
  let inDetails = false;
  const details: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.length === 0) {
      continue;
    }
    const typeMatch = /^(?:type|类型)\s*[:：]\s*([a-z]+)/i.exec(line);
    if (typeMatch && isCommitType(typeMatch[1].toLowerCase())) {
      type = typeMatch[1].toLowerCase() as ConventionalCommitType;
      continue;
    }
    const scopeMatch = /^(?:scope|范围)\s*[:：]\s*(.+)$/i.exec(line);
    if (scopeMatch) {
      scopeRaw = scopeMatch[1];
      continue;
    }
    if (/^(?:details|明细|详情)\s*[:：]?\s*$/i.test(line)) {
      inDetails = true;
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet && inDetails) {
      details.push(bullet[1].trim());
    }
  }
  if (!type) {
    const fallback = parseCommitMessageResponse(text);
    if (!fallback) {
      return null;
    }
    return {
      type: fallback.type,
      ...(fallback.scope ? { scope: fallback.scope } : {}),
      details: fallback.description.length > 0 ? [fallback.description] : [],
    };
  }
  const scope = normalizeScope(scopeRaw);
  return {
    type,
    ...(scope.length > 0 ? { scope } : {}),
    details: details.slice(0, 6),
  };
}

/** 构建摘要阶段提示词 */
export function buildSummaryPrompt(input: CommitSummaryInput): string {
  const prefix = `${input.type}${input.scope ? `(${input.scope})` : ''}:`;
  const detailPoints =
    input.details.length > 0
      ? input.details.map((detail) => `- ${detail}`).join('\n')
      : '- (无明细，请依据证据与统计归纳)';
  const excerpt = truncateCommitCodePointsOrThrow({
    text: input.evidence,
    maxCodePoints: 4_000,
    ellipsis: '\n…（证据过长已省略）',
  });
  return [
    '你负责为一次改动生成一行中文提交描述。',
    '<commit_metadata>',
    `commit_type: ${input.type}`,
    `scope: ${input.scope ?? '(none)'}`,
    `max_summary_chars: ${COMMIT_SUMMARY_MAX_CHARS}`,
    `expected_prefix_context: ${prefix}`,
    '</commit_metadata>',
    '<instructions>',
    '1. 使用中文概括整体改动，作为 type(scope): 之后的描述。',
    '2. 不要包含类型前缀、scope 前缀、结尾标点、引号或 Markdown。',
    '3. 优先综合明细的共有行为，不要照抄单条明细。',
    `4. 不超过 ${COMMIT_SUMMARY_MAX_CHARS} 个字符。`,
    '</instructions>',
    '<detail_points>',
    detailPoints,
    '</detail_points>',
    '<diff_statistics>',
    input.statText,
    '</diff_statistics>',
    '<evidence_excerpt>',
    excerpt,
    '</evidence_excerpt>',
    '<output_format>',
    '<summary>描述文本</summary>',
    '</output_format>',
  ].join('\n');
}

/** 从纯文本响应提取候选行并剥离提交类型前缀 */
function extractLineFallback(text: string): string {
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (
      line.length === 0 ||
      line.startsWith('<') ||
      line.startsWith('#') ||
      line.startsWith('- ') ||
      line.startsWith('```')
    ) {
      continue;
    }
    return line.replace(
      /^(?:feat|fix|docs|style|refactor|test|chore)(?:\([^)]+\))?\s*[:：]\s*/i,
      '',
    );
  }
  return '';
}

/** 归一化摘要：折叠空白、去引号与结尾标点，并按字符上限裁剪 */
function normalizeSummary(raw: string): string {
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/[。．.！!？?；;，,、：:]+$/g, '')
    .trim();
  const points = Array.from(cleaned);
  return points.length <= COMMIT_SUMMARY_MAX_CHARS
    ? cleaned
    : points.slice(0, COMMIT_SUMMARY_MAX_CHARS).join('');
}

/** 解析摘要响应（优先 <summary> 标签，回退整行提交信息） */
export function parseSummaryResponse(text: string): string | null {
  const tagged = /<summary>([\s\S]*?)<\/summary>/i.exec(text);
  const value = tagged && tagged[1].trim().length > 0 ? tagged[1] : extractLineFallback(text);
  const normalized = normalizeSummary(value);
  return normalized.length > 0 ? normalized : null;
}

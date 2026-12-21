/**
 * 写作检查：连续性 / 角色 / 时间线 / 视角 / 时态等问题的 JSON schema、任务说明与容错解析。
 */
import type { WritingCheckFinding, WritingFindingType } from './writing';

// 最多返回的发现数
export const MAX_FINDINGS = 20;

// 发现类型清单
export const FINDING_TYPES: WritingFindingType[] = [
  'continuity',
  'character',
  'timeline',
  'pov',
  'tense',
  'other',
];

// 检查回复的 JSON Schema
export const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['findings'],
  properties: {
    findings: {
      type: 'array',
      minItems: 0,
      maxItems: MAX_FINDINGS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'quote', 'problem', 'conflictsWith', 'suggestion'],
        properties: {
          type: { type: 'string', enum: FINDING_TYPES },
          quote: { type: 'string' },
          problem: { type: 'string' },
          conflictsWith: { type: 'string' },
          suggestion: { type: 'string' },
        },
      },
    },
  },
};

// 检查任务说明
export const WRITING_CHECK_TASK =
  'Check the scene for inconsistencies with the style notes, the story bible, the story so far and the ' +
  'state before the scene. Look for: continuity (facts, objects, places, who knows what), character ' +
  '(behaviour or voice that does not fit the entry), timeline, point of view slips, and tense slips. ' +
  'Report only real problems, at most 20, most serious first. For each, "quote" is the exact words from the ' +
  'scene (copy them, a short run of words, not a whole paragraph), "problem" says what is wrong, ' +
  '"conflictsWith" says what it contradicts, and "suggestion" is a short fix. "type" is one of ' +
  'continuity, character, timeline, pov, tense, other. If there are no problems, reply with an empty list. ' +
  'Reply as JSON: {"findings": [{"type": "continuity", "quote": "...", "problem": "...", ' +
  '"conflictsWith": "...", "suggestion": "..."}]}.';

// 是否为普通对象
function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// 尝试解析 JSON
function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// 从回复中找出 JSON 对象
function findJson(raw: string): unknown {
  const text = raw.trim();
  const whole = tryParse(text);
  if (isObj(whole) || Array.isArray(whole)) return whole;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) {
    const v = tryParse(fenced[1].trim());
    if (isObj(v) || Array.isArray(v)) return v;
  }
  const start = text.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i += 1;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}' && --depth === 0) {
        const v = tryParse(text.slice(start, i + 1));
        if (isObj(v)) return v;
      }
    }
  }
  return undefined;
}

// 解析检查回复；无法读取时返回空列表
export function parseWritingCheckReply(raw: string): WritingCheckFinding[] {
  const found = findJson(raw);
  const list = isObj(found) && Array.isArray(found.findings)
    ? found.findings
    : Array.isArray(found)
      ? found
      : [];
  const out: WritingCheckFinding[] = [];
  for (const item of list) {
    if (!isObj(item)) continue;
    const type = typeof item.type === 'string' && FINDING_TYPES.includes(item.type as WritingFindingType)
      ? (item.type as WritingFindingType)
      : 'other';
    const quote = typeof item.quote === 'string' ? item.quote.trim() : '';
    const problem = typeof item.problem === 'string' ? item.problem.trim() : '';
    if (!quote || !problem) continue;
    out.push({
      type,
      quote,
      problem,
      conflictsWith: typeof item.conflictsWith === 'string' ? item.conflictsWith.trim() : '',
      suggestion: typeof item.suggestion === 'string' ? item.suggestion.trim() : '',
    });
    if (out.length >= MAX_FINDINGS) break;
  }
  return out;
}

// 文本指纹（用于判断检查结果是否过期）
export function checkTextHash(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(16);
}

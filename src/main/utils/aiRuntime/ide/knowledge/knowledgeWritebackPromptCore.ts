/**
 * knowledgeWritebackPromptCore — 回写提取提示构建与模型输出 JSON 解析纯函数层
 *
 * 负责构建独立提取调用的 system/user 提示与严格 JSON 解析；
 * 候选字段校验见 knowledgeWritebackValidateCore。
 */
import type {
  KnowledgeWritebackPolicy,
  KnowledgeWriteMode,
} from '../../../nodeServer/types/ai/knowledgeType';
import type { ExtractionBaseRef } from './knowledgeWritebackValidateCore';

// info 提示输入长度上限
export const EXTRACTION_INPUT_MAX_CHARS = 30000;
export const EXTRACTION_RELATED_SNIPPET_MAX_CHARS = 400;
export const EXTRACTION_RELATED_TOTAL_MAX_CHARS = 6000;

// info 提取目标库上下文
export interface ExtractionBaseContext extends ExtractionBaseRef {
  /** 知识库名称 */
  name: string;
  /** 知识库描述 */
  description: string;
  /** 合并后的回写补充要求（库级 + 挂载级） */
  extractionInstructions: string;
  /** 挂载写入模式 */
  writeMode: KnowledgeWriteMode;
  /** 生效回写策略 */
  writebackPolicy: KnowledgeWritebackPolicy;
}

// info 关联已有文档片段（去重与定位参考）
export interface ExtractionRelatedSnippet {
  /** 所属知识库 ID */
  baseId: number;
  /** 知识项 ID */
  itemId: string;
  /** 知识项名称 */
  itemName: string;
  /** 片段内容 */
  snippet: string;
}

// info 提取提示输入
export interface ExtractionPromptInput {
  /** 本轮用户原话 */
  userText: string;
  /** 最终助手回答 */
  assistantText: string;
  /** 可写挂载库 */
  bases: readonly ExtractionBaseContext[];
  /** 相关已有片段 */
  relatedSnippets?: readonly ExtractionRelatedSnippet[];
}

// info JSON 解析结果
export type ParseExtractionResult =
  | { ok: true; candidates: unknown[] }
  | { ok: false; error: string };

/**
 * 构建回写提取 system 提示（固定文本，不拼动态内容）
 * @returns system 提示
 */
export function buildExtractionSystemPrompt(): string {
  return [
    'You are a strict knowledge write-back extractor running AFTER a completed assistant answer.',
    'Decide whether the completed turn contains durable knowledge worth saving into the provided writable knowledge bases.',
    'Output ONLY a strict JSON object, no markdown fences, no explanations outside JSON:',
    '{"candidates":[{"baseId":1,"action":"create|append|revise|conflict","targetItemId":"optional","title":"optional","markdown":"...","oldText":"optional","reason":"...","confidence":0.0}]}',
    'Rules:',
    '- Return {"candidates":[]} when nothing is durable enough; never invent knowledge.',
    '- Prefer reusable decisions, verified facts, workflows, preferences or lessons stated/confirmed by the user or verified in the answer.',
    '- Never store credentials, API keys, tokens, private keys, passwords or ephemeral/noisy output.',
    '- Only use baseId values from the provided writable knowledge bases list; otherwise omit the candidate.',
    '- create: new document requires title and markdown. append: add markdown to targetItemId. revise: replace the unique oldText in targetItemId with markdown; oldText must appear exactly once in the target document. conflict: report an uncertain/conflicting target change.',
    '- markdown must contain only the new or revised Markdown, never a rewrite of the whole unrelated document.',
    '- confidence is a number between 0 and 1; be conservative and honest.',
  ].join('\n');
}

// info 单行压缩（提示展示用）
function compactOneLine(value: string): string {
  return value.replace(/\s+/gu, ' ').trim();
}

/**
 * 构建回写提取 user 提示（截断超长输入与关联片段）
 * @param input 提示输入
 * @returns user 提示文本
 */
export function buildExtractionUserPrompt(input: ExtractionPromptInput): string {
  // info 合并用户原话与助手回答并按上限截断
  const rawConversation = `User message:\n${input.userText}\n\nFinal assistant answer:\n${input.assistantText}`;
  const conversation =
    rawConversation.length > EXTRACTION_INPUT_MAX_CHARS
      ? `${rawConversation.slice(0, EXTRACTION_INPUT_MAX_CHARS)}\n…[truncated]`
      : rawConversation;
  // info 目标库清单
  const basesLines = input.bases.map((base) => ({
    baseId: base.baseId,
    name: base.name,
    description: base.description.slice(0, 2000),
    extractionInstructions: base.extractionInstructions.slice(0, 4000),
    writeMode: base.writeMode,
    writebackPolicy: base.writebackPolicy,
  }));
  // info 关联片段在总预算内截断并压缩
  const related: Array<{ baseId: number; itemId: string; itemName: string; snippet: string }> = [];
  let relatedBudget = EXTRACTION_RELATED_TOTAL_MAX_CHARS;
  for (const snippet of input.relatedSnippets ?? []) {
    if (relatedBudget <= 0) {
      break;
    }
    const content = compactOneLine(snippet.snippet).slice(
      0,
      Math.min(EXTRACTION_RELATED_SNIPPET_MAX_CHARS, relatedBudget),
    );
    if (!content) {
      continue;
    }
    related.push({
      baseId: snippet.baseId,
      itemId: snippet.itemId,
      itemName: snippet.itemName,
      snippet: content,
    });
    relatedBudget -= content.length;
  }
  return [
    'Completed conversation turn:',
    conversation,
    '',
    'Writable knowledge bases (baseId → metadata):',
    JSON.stringify(basesLines),
    '',
    related.length > 0 ? 'Related existing knowledge snippets (for deduplication/location):' : 'Related existing knowledge snippets: none',
    ...(related.length > 0 ? [JSON.stringify(related)] : []),
    '',
    'Return the strict JSON object now.',
  ].join('\n');
}

/**
 * 解析模型返回的提取 JSON（允许剥离 markdown 代码围栏）
 * @param raw 模型原文
 * @returns 解析结果
 */
export function parseExtractionOutput(raw: string): ParseExtractionResult {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: '模型返回为空' };
  }
  // info 剥离可能的 ```json 围栏
  let text = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(text);
  if (fenced) {
    text = (fenced[1] ?? '').trim();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      error: `模型输出不是合法 JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: '模型输出必须为 JSON 对象' };
  }
  const candidates = (parsed as { candidates?: unknown }).candidates;
  if (!Array.isArray(candidates)) {
    return { ok: false, error: '模型输出缺少 candidates 数组' };
  }
  return { ok: true, candidates };
}

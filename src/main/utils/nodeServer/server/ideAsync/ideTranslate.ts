/**
 * ideTranslate — 辅助模型批量翻译接口。
 * 接收键值文本列表与目标语言，单次调用翻译角色模型（未配置回落默认模型链），
 * 返回 key→译文映射；任何失败回落原文，保证渲染层始终可渲染。
 */

import { generateText } from 'ai';
import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../../aiRuntime/core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../../aiRuntime/core/types';
import {
  resolveIdeAuxiliaryModelConfig,
  resolveIdeModelRuntimeConfig,
} from '../../../aiRuntime/ide/chat/ideChatService';

/** 翻译批量上限（条）——超过截断，防 token 爆炸 */
const TRANSLATE_MAX_ITEMS = 60;

/** 翻译单条文本长度上限（字符） */
const TRANSLATE_TEXT_MAX_CHARS = 4000;

/** 单次请求的待翻译文本总字符预算，超出则拆分为多个批次 */
const TRANSLATE_MAX_TOTAL_CHARS = 2_000;

/** 批次并发上限：多批并发压缩总耗时，避免长 README 触发前端请求超时 */
const TRANSLATE_BATCH_CONCURRENCY = 3;

/** 模型输出预算（批量译文 JSON 富余） */
const TRANSLATE_MAX_OUTPUT_TOKENS = 8000;

/** 模型调用超时（毫秒） */
const TRANSLATE_TIMEOUT_MS = 90_000;

/** 翻译规则提示词（只输出 JSON 对象，保留技术标识符与 Markdown 结构） */
const TRANSLATE_SYSTEM_PROMPT = [
  '你是翻译引擎。把 items 中每条 text 翻译为 targetLocale 指定的语言。',
  '只输出一个 JSON 对象，键为 item.key，值为译文；不要输出解释、前后缀或 Markdown 代码围栏。',
  '保留代码标识符、文件路径、命令、URL、变量名与 Markdown 结构标记，不要翻译这些内容。',
].join('\n');

/** 单条待翻译文本 */
export interface IdeTranslateItem {
  key: string;
  text: string;
}

/** 翻译请求体 */
export interface IdeTranslateReq {
  texts: IdeTranslateItem[];
  targetLocale: 'zh-CN' | 'en';
}

/**
 * 翻译响应体。
 * - ok=true：translations 仅包含模型实际返回且非空的 key，缺失 key 由渲染层回落原文并标记失败；
 * - ok=false（解析失败/无可用模型/调用异常）：translations 为完整原文映射，整批按失败处理。
 */
export interface IdeTranslateResp {
  ok: boolean;
  translations: Record<string, string>;
}

/** 模型输出解析结果 */
interface ParsedTranslations {
  /** ok 是否表示至少有一个 key 成功 */
  ok: boolean;
  /** 成功解析的 key→译文（失败时回落完整原文映射） */
  translations: Record<string, string>;
}

/** 归一待翻译条目：过滤非法键，截断条数与单条长度，保留完整原文供回落 */
function normalizeItems(texts: IdeTranslateItem[]): IdeTranslateItem[] {
  return texts
    .filter((item) => item && typeof item.key === 'string' && item.key.length > 0)
    .slice(0, TRANSLATE_MAX_ITEMS)
    .map((item) => ({
      key: item.key,
      text: typeof item.text === 'string' ? item.text : '',
    }));
}

/** 构造原文映射（失败回落与缺失 key 回落的基准） */
function buildSourceMap(items: IdeTranslateItem[]): Record<string, string> {
  const sourceMap: Record<string, string> = {};
  for (const item of items) {
    sourceMap[item.key] = item.text;
  }
  return sourceMap;
}

/** 尝试解析模型输出：优先直解，仅整体被围栏包裹时才剥除 */
function tryParseJson(raw: string): unknown {
  const text = raw.trim();
  try {
    return JSON.parse(text);
  } catch {
    // info 直解失败再判断是否整体被围栏包裹（避免截断译文内含的代码块）
  }
  const fenced = /^```(?:json)?\s*([\s\S]*)```\s*$/i.exec(text);
  if (!fenced) {
    return undefined;
  }
  try {
    return JSON.parse(fenced[1].trim());
  } catch {
    return undefined;
  }
}

/**
 * 解析模型输出：只收集模型实际返回且非空的 key。
 * 非 JSON、空对象或零个可用译文均视为解析失败，回落完整原文映射并置 ok=false；
 * 部分 key 缺失时仅返回成功 key，ok 取「是否至少有一个 key 成功」。
 */
function parseTranslations(
  raw: string,
  sourceMap: Record<string, string>,
): ParsedTranslations {
  const parsed = tryParseJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, translations: { ...sourceMap } };
  }
  const record = parsed as Record<string, unknown>;
  const translations: Record<string, string> = {};
  for (const key of Object.keys(sourceMap)) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      translations[key] = value;
    }
  }
  if (Object.keys(translations).length === 0) {
    return { ok: false, translations: { ...sourceMap } };
  }
  return { ok: true, translations };
}

/** 按并发上限执行任务，保持结果与输入顺序一致（有界并发，避免模型请求风暴） */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) {
        return;
      }
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

/** 按总字符预算拆分待翻译条目，保证单次请求文本量可控 */
function splitItemsByCharBudget(items: IdeTranslateItem[]): IdeTranslateItem[][] {
  const batches: IdeTranslateItem[][] = [];
  let current: IdeTranslateItem[] = [];
  let currentChars = 0;
  for (const item of items) {
    const cost = item.text.length;
    // info 达到预算上限时先冲刷当前批次，再开启新批次
    if (current.length > 0 && currentChars + cost > TRANSLATE_MAX_TOTAL_CHARS) {
      batches.push(current);
      current = [];
      currentChars = 0;
    }
    current.push(item);
    currentChars += cost;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

/** 解析翻译模型配置：翻译角色显式配置优先，否则走默认模型链 */
function resolveTranslateModelConfig(): AIAssistantRuntimeConfig | null {
  const auxiliary = resolveIdeAuxiliaryModelConfig('translate');
  if (auxiliary) {
    return auxiliary;
  }
  const fallback = resolveIdeModelRuntimeConfig();
  return fallback.ok ? fallback.config : null;
}

/** 批量翻译请求（目标语言归一为 zh-CN / en） */
function normalizeTargetLocale(value: unknown): 'zh-CN' | 'en' {
  return value === 'en' ? 'en' : 'zh-CN';
}

/** 构造超时中止信号：优先原生 AbortSignal.timeout，缺失时用控制器兜底并返回清理函数 */
function createTimeoutSignal(): { signal: AbortSignal; dispose: () => void } {
  if (typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(TRANSLATE_TIMEOUT_MS), dispose: () => undefined };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS);
  return { signal: controller.signal, dispose: () => clearTimeout(timer) };
}

/**
 * 批量翻译 handler：空输入直接返回；模型不可用或异常时返回原文映射。
 */
export async function ideTranslateHandler({
  requestBody,
}: {
  requestBody: { body: IdeTranslateReq };
}): Promise<IdeTranslateResp> {
  const body = requestBody?.body;
  const texts = Array.isArray(body?.texts) ? body.texts : [];
  const targetLocale = normalizeTargetLocale(body?.targetLocale);
  const items = normalizeItems(texts);
  const sourceMap = buildSourceMap(items);
  if (items.length === 0) {
    return { ok: true, translations: {} };
  }

  let config: AIAssistantRuntimeConfig | null;
  try {
    config = resolveTranslateModelConfig();
  } catch (err) {
    aiLogger.warn(
      `[ide-translate] 模型配置解析失败，回落原文: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { ok: false, translations: sourceMap };
  }
  if (!config) {
    aiLogger.warn('[ide-translate] 无可用模型配置，回落原文');
    return { ok: false, translations: sourceMap };
  }

  const promptItems = items.map((item) => ({
    key: item.key,
    text: item.text.slice(0, TRANSLATE_TEXT_MAX_CHARS),
  }));
  // info 按总字符预算分批 + 有界并发翻译：单批文本量可控，长 README 也不会累计超过前端请求超时
  const batches = splitItemsByCharBudget(promptItems);
  const translations: Record<string, string> = {};
  let anySuccess = false;
  const parsedBatches = await mapWithConcurrency(
    batches,
    TRANSLATE_BATCH_CONCURRENCY,
    async (batch): Promise<ParsedTranslations | null> => {
      const timeout = createTimeoutSignal();
      try {
        const res = await generateText({
          model: createLanguageModel(config),
          system: TRANSLATE_SYSTEM_PROMPT,
          prompt: JSON.stringify({ targetLocale, items: batch }),
          maxOutputTokens: TRANSLATE_MAX_OUTPUT_TOKENS,
          temperature: 0,
          abortSignal: timeout.signal,
        });
        return parseTranslations(res.text, buildSourceMap(batch));
      } catch (err) {
        // info 单批失败不影响其他批次，缺失 key 由渲染层回落原文并标记失败
        aiLogger.warn(
          `[ide-translate] 单批翻译失败，回落原文: ${err instanceof Error ? err.message : String(err)}`,
        );
        return null;
      } finally {
        timeout.dispose();
      }
    },
  );
  for (const parsed of parsedBatches) {
    if (parsed?.ok) {
      anySuccess = true;
      Object.assign(translations, parsed.translations);
    }
  }

  if (!anySuccess) {
    return { ok: false, translations: sourceMap };
  }
  return { ok: true, translations };
}

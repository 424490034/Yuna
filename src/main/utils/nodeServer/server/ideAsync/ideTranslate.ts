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

/** 模型输出预算（批量译文 JSON 富余） */
const TRANSLATE_MAX_OUTPUT_TOKENS = 8000;

/** 模型调用超时（毫秒） */
const TRANSLATE_TIMEOUT_MS = 30_000;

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

/** 翻译响应体（ok=false 时 translations 为原文映射） */
export interface IdeTranslateResp {
  ok: boolean;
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

/** 解析模型输出并逐 key 回填；缺失或非法值回落原文 */
function parseTranslations(
  raw: string,
  sourceMap: Record<string, string>,
): Record<string, string> {
  const parsed = tryParseJson(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return sourceMap;
  }
  const record = parsed as Record<string, unknown>;
  const translations: Record<string, string> = { ...sourceMap };
  for (const key of Object.keys(sourceMap)) {
    const value = record[key];
    if (typeof value === 'string' && value.trim().length > 0) {
      translations[key] = value;
    }
  }
  return translations;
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
}): Promise<{ data: IdeTranslateResp }> {
  const body = requestBody?.body;
  const texts = Array.isArray(body?.texts) ? body.texts : [];
  const targetLocale = normalizeTargetLocale(body?.targetLocale);
  const items = normalizeItems(texts);
  const sourceMap = buildSourceMap(items);
  if (items.length === 0) {
    return { data: { ok: true, translations: {} } };
  }

  try {
    const config = resolveTranslateModelConfig();
    if (!config) {
      aiLogger.warn('[ide-translate] 无可用模型配置，回落原文');
      return { data: { ok: false, translations: sourceMap } };
    }
    const promptItems = items.map((item) => ({
      key: item.key,
      text: item.text.slice(0, TRANSLATE_TEXT_MAX_CHARS),
    }));
    const timeout = createTimeoutSignal();
    try {
      const res = await generateText({
        model: createLanguageModel(config),
        system: TRANSLATE_SYSTEM_PROMPT,
        prompt: JSON.stringify({ targetLocale, items: promptItems }),
        maxOutputTokens: TRANSLATE_MAX_OUTPUT_TOKENS,
        temperature: 0,
        abortSignal: timeout.signal,
      });
      return { data: { ok: true, translations: parseTranslations(res.text, sourceMap) } };
    } finally {
      timeout.dispose();
    }
  } catch (err) {
    aiLogger.warn(
      `[ide-translate] 翻译失败，回落原文: ${err instanceof Error ? err.message : String(err)}`,
    );
    return { data: { ok: false, translations: sourceMap } };
  }
}

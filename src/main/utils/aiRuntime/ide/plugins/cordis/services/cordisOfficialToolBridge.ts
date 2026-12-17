/**
 * cordisOfficialToolBridge — 官方工具服务（ToolsService）与宿主模型工具面的桥。
 *
 * 职责：
 *   1. 按当前会话代理门面作用域列出官方可见工具定义（含 PTC program 工具）
 *   2. 经官方 `tools.execute` 执行单个工具调用并解析批量结算结果
 *   3. 把官方 content 块（text / image attachment）转换为模型可消费的 content 块
 *   4. 提取 `additionalContexts` 文本与 `concluded` 轮次结束信号
 */
import type { ToolResultOutput } from '@ai-sdk/provider-utils';

import { getOfficialAttachmentsService, getOfficialToolsService } from './dshSessionCompat';

/** 官方工具列表项（模型可见投影） */
export interface OfficialToolListItem {
  /** 工具名 */
  name: string;
  /** 工具描述 */
  description: string;
  /** 参数 JSON Schema */
  parameters: Record<string, unknown>;
  /** 是否延迟加载 */
  deferLoading?: boolean;
}

/** 模型可见 content 块（AI SDK content 输出子集） */
export type OfficialToolContentBlock =
  | { type: 'text'; text: string }
  | { type: 'media'; data: string; mediaType: string };

/** 官方工具单次调用结果 */
export interface OfficialToolCallOutcome {
  /** 是否执行失败 */
  isError: boolean;
  /** 失败消息（isError 为真时） */
  errorMessage?: string;
  /** 成功时的模型可见内容块 */
  content: OfficialToolContentBlock[];
  /** 附加上下文文本列表（逐条入队下一轮注入） */
  additionalContextTexts: string[];
  /** 是否要求本轮在本次工具调用后结束 */
  concluded: boolean;
}

/**
 * 判定值是否为普通记录
 *
 * @param value 待判定值
 * @returns 是否为非数组对象
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 把值转换为可安全传递的参数 schema（无损 JSON 深拷贝）
 *
 * @param value 原始 schema
 * @returns 参数 schema 对象；无法转换时返回空 object schema
 */
function cloneParametersSchema(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    return { type: 'object', properties: {} };
  }
  try {
    const cloned = JSON.parse(JSON.stringify(value)) as unknown;
    if (isRecord(cloned)) {
      return cloned;
    }
  } catch {
    // info 无法序列化时回退空 schema
  }
  return { type: 'object', properties: {} };
}

/**
 * 归一官方工具定义列表为模型可见投影
 *
 * @param raw 官方 getAll 返回值
 * @returns 工具列表项数组
 */
function normalizeOfficialToolList(raw: unknown): OfficialToolListItem[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: OfficialToolListItem[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.name !== 'string' || entry.name === '') {
      continue;
    }
    items.push({
      name: entry.name,
      description: typeof entry.description === 'string' ? entry.description : '',
      parameters: cloneParametersSchema(entry.parameters),
      ...(entry.deferLoading === true ? { deferLoading: true } : {}),
    });
  }
  return items;
}

/**
 * 列出指定作用域（当前会话代理门面）可见的官方工具
 *
 * @param scope 代理门面作用域
 * @returns 工具列表项数组；服务不可用时为空
 */
export async function listOfficialAgentTools(scope: unknown): Promise<OfficialToolListItem[]> {
  const service = getOfficialToolsService();
  if (!service || typeof service.getAll !== 'function') {
    return [];
  }
  try {
    const raw = await Promise.resolve(service.getAll(scope));
    return normalizeOfficialToolList(raw);
  } catch {
    // info 作用域尚无可用根注册表时按空工具面处理
    return [];
  }
}

/**
 * 读取图片附件为 base64 media 块
 *
 * @param attachment 官方图片附件引用
 * @param signal 取消信号
 * @returns AI SDK media 内容块
 */
async function readAttachmentAsMedia(
  attachment: unknown,
  signal?: AbortSignal,
): Promise<OfficialToolContentBlock> {
  const attachments = getOfficialAttachmentsService();
  if (!attachments || typeof attachments.readImage !== 'function') {
    throw new Error('附件服务不可用，无法读取工具结果的图片内容');
  }
  const stored = await attachments.readImage(attachment, signal);
  const mediaType =
    stored.ref && typeof stored.ref.mediaType === 'string' && stored.ref.mediaType
      ? stored.ref.mediaType
      : isRecord(attachment) && typeof attachment.mediaType === 'string'
        ? attachment.mediaType
        : 'image/png';
  return {
    type: 'media',
    data: Buffer.from(stored.data).toString('base64'),
    mediaType,
  };
}

/**
 * 转换官方 content 块为模型可见内容块
 *
 * @param rawContent 官方结果 content 数组
 * @param signal 取消信号
 * @returns 模型可见内容块数组
 */
async function convertContentBlocks(
  rawContent: unknown,
  signal?: AbortSignal,
): Promise<OfficialToolContentBlock[]> {
  if (!Array.isArray(rawContent)) {
    return [];
  }
  const blocks: OfficialToolContentBlock[] = [];
  for (const raw of rawContent) {
    if (!isRecord(raw)) {
      continue;
    }
    if (raw.type === 'text' && typeof raw.text === 'string') {
      blocks.push({ type: 'text', text: raw.text });
      continue;
    }
    if (raw.type === 'image' && isRecord(raw.attachment)) {
      blocks.push(await readAttachmentAsMedia(raw.attachment, signal));
      continue;
    }
    blocks.push({
      type: 'text',
      text: `[${typeof raw.type === 'string' ? raw.type : 'unknown'} content omitted]`,
    });
  }
  return blocks;
}

/**
 * 从单条附加上下文消息提取文本
 *
 * @param context 官方消息对象
 * @returns 文本内容；无法提取时为空串
 */
function extractContextMessageText(context: unknown): string {
  if (typeof context === 'string') {
    return context;
  }
  if (!isRecord(context)) {
    return '';
  }
  const content = context.content;
  if (typeof content === 'string') {
    return content;
  }
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block);
      continue;
    }
    if (!isRecord(block)) {
      continue;
    }
    if (block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    } else if (block.type === 'image') {
      parts.push('[image omitted]');
    }
  }
  return parts.filter((text) => text.length > 0).join('\n');
}

/**
 * 提取附加上上下文消息列表的文本数组
 *
 * @param rawContexts 官方 additionalContexts 数组
 * @returns 非空文本数组
 */
function extractAdditionalContextTexts(rawContexts: unknown): string[] {
  if (!Array.isArray(rawContexts)) {
    return [];
  }
  const texts: string[] = [];
  for (const context of rawContexts) {
    const text = extractContextMessageText(context);
    if (text.trim().length > 0) {
      texts.push(text);
    }
  }
  return texts;
}

/**
 * 经官方工具服务执行单个工具调用
 *
 * @param params 工具名、参数、取消信号、调用 id 与代理门面
 * @returns 解析后的官方执行结果
 */
export async function runOfficialToolCall(params: {
  /** 工具名 */
  name: string;
  /** 模型参数 */
  args: unknown;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 调用 id */
  callId: string;
  /** 代理门面作用域 */
  agent: unknown;
}): Promise<OfficialToolCallOutcome> {
  const service = getOfficialToolsService();
  const execute = service?.execute;
  if (!service || typeof execute !== 'function') {
    throw new Error('官方工具服务不可用');
  }
  const rawBatch = await Promise.resolve(
    execute.call(service, {
      calls: [
        {
          id: params.callId,
          name: params.name,
          arguments: JSON.stringify(params.args ?? {}),
        },
      ],
      ...(params.signal ? { signal: params.signal } : {}),
      ...(params.agent !== undefined ? { agent: params.agent } : {}),
    }),
  );
  const batch = isRecord(rawBatch) ? rawBatch : {};
  const rawResults = Array.isArray(batch.results) ? batch.results : [];
  const entry =
    rawResults.find((item) => isRecord(item) && item.callId === params.callId) ?? rawResults[0];
  if (!isRecord(entry) || !isRecord(entry.result)) {
    throw new Error(`官方工具 "${params.name}" 未返回执行结果`);
  }
  const result = entry.result;
  const additionalContextTexts = extractAdditionalContextTexts(batch.additionalContexts);
  const concluded = batch.concluded === true || result.concludesTurn === true;
  if (result.isError === true) {
    const errorRecord = isRecord(result.error) ? result.error : {};
    const errorMessage =
      typeof errorRecord.message === 'string' && errorRecord.message.length > 0
        ? errorRecord.message
        : `工具 "${params.name}" 执行失败`;
    return {
      isError: true,
      errorMessage,
      content: [],
      additionalContextTexts,
      concluded,
    };
  }
  const content = await convertContentBlocks(result.content, params.signal);
  return {
    isError: false,
    content,
    additionalContextTexts,
    concluded,
  };
}

/**
 * 把宿主返回的模型可见内容块转换为 AI SDK 模型输出
 *
 * @param output 工具 execute 返回值
 * @returns AI SDK ToolResultOutput
 */
export function toOfficialToolModelOutput(output: unknown): ToolResultOutput {
  if (isRecord(output) && output.type === 'content' && Array.isArray(output.value)) {
    return output as unknown as ToolResultOutput;
  }
  if (typeof output === 'string') {
    return { type: 'text', value: output };
  }
  return { type: 'text', value: JSON.stringify(output ?? null) ?? '' };
}

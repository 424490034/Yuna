/**
 * cordisLlmBridgeTypes — cordis llm 流桥的窄类型面。
 *
 * 官方 llm 服务类型不进主仓类型图（避免 import 官方包），本模块以结构类型
 * 声明 stream 消费面与 StreamChunk 形态（口径 = 官方 packages/llm types.ts）。
 * stream 源的注入/读取由 cordisLlmModelsRegistry 同源的宿主挂载点负责。
 */

/** 官方 StreamChunk（消费面子集；block-start 宿主零消费但保留类型完整性） */
export type CordisLlmStreamChunk =
  | { type: 'block-start'; index: number; blockType: string }
  | { type: 'text-delta'; index: number; text: string }
  | { type: 'reasoning-delta'; index: number; text: string }
  | { type: 'tool-call-delta'; index: number; id: string; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: unknown }
  | { type: 'usage'; usage: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } }
  | { type: 'finish'; reason: { kind: string }; usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } };

/** 官方 GenerateOptions 消费面（provider/model/messages 必填） */
export interface CordisLlmStreamOptions {
  provider: string;
  model: string;
  messages: Array<{ role: 'user' | 'assistant' | 'tool'; content: string }>;
  system?: string;
  reasoningEffort?: string;
  signal?: AbortSignal;
}

/** 官方 llm 服务 stream 消费面（ctx.llm.stream） */
export interface CordisLlmStreamSource {
  stream: (options: CordisLlmStreamOptions) => AsyncIterable<CordisLlmStreamChunk>;
}

/** stream 源（宿主挂载点注入；进程级单例） */
let streamSource: CordisLlmStreamSource | undefined;

/**
 * 注入官方 llm stream 源（cordisHostServiceMount 挂载 modules.llm 后调用）
 *
 * @param ctx cordis ctx（读取 llm 服务面）
 */
export function setCordisLlmStreamSource(ctx: unknown): void {
  const llm = (ctx as { llm?: { stream?: unknown } } | null)?.llm;
  streamSource =
    llm && typeof (llm as { stream?: unknown }).stream === 'function'
      ? { stream: (llm as { stream: CordisLlmStreamSource['stream'] }).stream.bind(llm) }
      : undefined;
}

/** 清空 stream 源（运行时整体关闭时调用） */
export function resetCordisLlmStreamSource(): void {
  streamSource = undefined;
}

/**
 * 读取 llm stream 源（桥消费；未挂载返回 undefined）
 *
 * @returns stream 源
 */
export function getCordisLlmStreamSource(): CordisLlmStreamSource | undefined {
  return streamSource;
}

/**
 * 解析插件模型条目 id（`plm-<provider>:<modelId>`）为路由段
 *
 * @param entryId 条目 id
 * @returns 解析结果；非 `plm-` 形态返回 null
 */
export function parseCordisModelEntryId(
  entryId: string,
): { provider: string; modelId: string } | null {
  if (!entryId.startsWith('plm-')) {
    return null;
  }
  const rest = entryId.slice(4);
  const separator = rest.indexOf(':');
  if (separator <= 0 || separator === rest.length - 1) {
    return null;
  }
  return { provider: rest.slice(0, separator), modelId: rest.slice(separator + 1) };
}

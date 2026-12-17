/**
 * cordisLlmBridgeTypes — cordis llm 流桥的窄类型面。
 *
 * 官方 llm 服务类型不进主仓类型图（避免 import 官方包），本模块以结构类型
 * 声明 stream 消费面与 StreamChunk 形态（口径 = 官方 packages/llm types.ts）。
 * stream 源的注入/读取由 cordisLlmModelsRegistry 同源的宿主挂载点负责。
 */

/** 官方 LlmFailure（终态失败事实；口径 = 官方 packages/llm LlmFailure） */
export interface CordisLlmFailure {
  /** 面向用户的失败说明 */
  message: string;
  /** provider 无关的稳定机器码 */
  code: string;
  /** provider 返回的 HTTP 状态码（可得时） */
  status?: number;
  /** provider 建议的重试等待（毫秒） */
  providerRetryAfterMs?: number;
  /** provider 下发的请求标识（诊断用） */
  requestId?: string;
  /** 需要额外占位的最旧输入图片数量（图片预算拒绝时由适配器给出） */
  offloadImages?: number;
}

/** 官方 FinishReason（终态原因；error/aborted 携带 failure 事实） */
export interface CordisLlmFinishReason {
  /** 终态类别（官方 merge-extensible，插件可扩展） */
  kind: string;
  /** 失败事实（error/aborted 时存在） */
  failure?: CordisLlmFailure;
}

/** 官方 StreamChunk（消费面子集；block-start 宿主零消费但保留类型完整性） */
export type CordisLlmStreamChunk =
  | { type: 'block-start'; index: number; blockType: string }
  | { type: 'text-delta'; index: number; text: string }
  | { type: 'reasoning-delta'; index: number; text: string }
  | { type: 'tool-call-delta'; index: number; id: string; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: unknown }
  | { type: 'usage'; usage: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } }
  | { type: 'finish'; reason: CordisLlmFinishReason; usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number } };

/** 官方内容块（桥消费子集：文本/思考/工具调用） */
export type CordisLlmContentBlock =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'tool-call'; id: string; name: string; arguments: string };

/** 官方单次请求用户消息（无持久身份/来源） */
export interface CordisLlmUserMessage {
  /** 消息角色 */
  role: 'user';
  /** 消息内容块数组（官方 RequestMessage.content 必为块数组） */
  content: CordisLlmContentBlock[];
}

/** 官方助手消息（必须携带模型来源：LlmRuntime.forAdapter 读取 source.replayState） */
export interface CordisLlmAssistantMessage {
  /** 稳定消息 id */
  id: string;
  /** 消息角色 */
  role: 'assistant';
  /** 消息内容块数组 */
  content: CordisLlmContentBlock[];
  /** 模型来源（kind=model + 目标 provider/model） */
  source: { kind: 'model'; provider: string; model: string };
}

/** 官方工具结果消息（内容为块数组并绑定对应工具调用 id） */
export interface CordisLlmToolMessage {
  /** 稳定消息 id */
  id: string;
  /** 消息角色 */
  role: 'tool';
  /** 工具结果内容块数组 */
  content: CordisLlmContentBlock[];
  /** 工具来源（绑定调用 id） */
  source: { kind: 'tool'; callId: string };
  /** 对应工具调用 id */
  toolCallId: string;
  /** 是否表示工具执行失败 */
  isError?: boolean;
}

/** 官方 GenerateOptions.messages 消费面（消息/系统提示/工具调用历史） */
export type CordisLlmRequestMessage =
  | CordisLlmUserMessage
  | CordisLlmAssistantMessage
  | CordisLlmToolMessage;

/** 官方 GenerateOptions 消费面（provider/model/messages 必填） */
export interface CordisLlmStreamOptions {
  /** provider 路由 id */
  provider: string;
  /** 模型 id */
  model: string;
  /** 请求消息列表（官方块数组与来源契约） */
  messages: CordisLlmRequestMessage[];
  /** 顶层系统提示（与消息内系统块等价） */
  system?: string;
  /** 思考档位 */
  reasoningEffort?: string;
  /** 中止信号 */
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

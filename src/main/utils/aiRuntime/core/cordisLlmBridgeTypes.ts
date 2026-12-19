/**
 * cordisLlmBridgeTypes — cordis llm 流桥的窄类型面。
 *
 * 官方 llm 服务类型不进主仓类型图（避免 import 官方包），本模块以结构类型
 * 声明 stream 消费面与 StreamChunk 形态（口径 = 官方 packages/llm types.ts）。
 * stream 源的注入/读取由 cordisLlmModelsRegistry 同口径的宿主挂载点负责。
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

/** 官方内容附件：图片引用（窄面，同官方 ImageAttachmentRef 形态） */
export interface CordisLlmImageAttachmentRef {
  /** 附件存储标识 */
  attachmentId: string;
  /** 归一化媒体类型 */
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  /** 字节数 */
  bytes: number;
  /** 宽度 */
  width: number;
  /** 高度 */
  height: number;
  /** 展示名称 */
  name?: string;
}

/** 官方内容附件：文件引用（窄面，同官方 FileAttachmentRef 形态） */
export interface CordisLlmFileAttachmentRef {
  /** 附件存储标识 */
  attachmentId: string;
  /** 展示文件名 */
  name: string;
  /** 字节数 */
  bytes: number;
}

/** 官方 TokenUsage（消费面；input/output 必填，其余可选） */
export interface CordisLlmUsage {
  /** 未命中缓存的输入 token 数 */
  inputTokens: number;
  /** 输出 token 数（含推理 token） */
  outputTokens: number;
  /** 全链路总 token 数（可选） */
  totalTokens?: number;
  /** 缓存读取 token 数 */
  cacheReadTokens?: number;
  /** 缓存写入 token 数 */
  cacheWriteTokens?: number;
  /** 推理 token 数（输出子集） */
  reasoningTokens?: number;
}

/** 官方 StreamChunk（消费面子集；block-start 宿主零消费但保留类型完整性） */
export type CordisLlmStreamChunk =
  | { type: 'block-start'; index: number; blockType: string }
  | { type: 'text-delta'; index: number; text: string }
  | { type: 'reasoning-delta'; index: number; text: string }
  | { type: 'tool-call-delta'; index: number; id: string; name?: string; argumentsDelta: string }
  | { type: 'block-end'; index: number; block: unknown }
  | { type: 'usage'; usage: CordisLlmUsage }
  | { type: 'finish'; reason: CordisLlmFinishReason };

/** 官方内容块（桥消费子集：文本/思考/图片/文件/工具调用/工具变更） */
export type CordisLlmContentBlock =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | { type: 'image'; attachment: CordisLlmImageAttachmentRef; offloaded?: true }
  | { type: 'file'; attachment: CordisLlmFileAttachmentRef }
  | { type: 'tool-call'; id: string; name: string; arguments: string }
  | { type: 'tool-addition'; toolName: string }
  | { type: 'tool-removal'; toolName: string };

/** 官方单次请求用户消息（无持久身份/来源） */
export interface CordisLlmUserMessage {
  /** 消息角色 */
  role: 'user';
  /** 消息内容块数组（官方 RequestMessage.content 必为块数组） */
  content: CordisLlmContentBlock[];
}

/** 官方系统消息（中段系统提示原位保留时使用：带稳定身份与来源） */
export interface CordisLlmSystemMessage {
  /** 稳定消息 id */
  id: string;
  /** 消息角色 */
  role: 'system';
  /** 消息内容块数组 */
  content: CordisLlmContentBlock[];
  /** 系统提示来源 */
  source: { kind: 'system-prompt' };
}

/** 官方开发者消息（工具变更历史；桥无 ai-sdk 来源，保留契约兼容） */
export interface CordisLlmDeveloperMessage {
  /** 稳定消息 id */
  id: string;
  /** 消息角色 */
  role: 'developer';
  /** 消息内容块数组 */
  content: CordisLlmContentBlock[];
  /** 任意消息来源 */
  source: { kind: string };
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
  | CordisLlmSystemMessage
  | CordisLlmDeveloperMessage
  | CordisLlmAssistantMessage
  | CordisLlmToolMessage;

/** 官方工具声明（窄面：桥下发字段；description 必填 string） */
export interface CordisLlmToolSchema {
  /** 延迟加载声明（保真透传） */
  deferLoading?: true;
  /** 工具名 */
  name: string;
  /** 工具说明 */
  description: string;
  /** JSON Schema 参数表 */
  parameters: Record<string, unknown>;
}

/** 官方工具变更历史（developer 消息解析可信声明用；桥默认不下发） */
export interface CordisLlmToolHistory {
  /** 历史起点的完整工具声明 */
  tools: CordisLlmToolSchema[];
  /** 按顺序的 developer 更新记录 */
  updates: Array<{
    /** 对应 developer 消息 id */
    messageId: string;
    /** 该条更新激活的工具声明 */
    additions: CordisLlmToolSchema[];
  }>;
}

/** 官方推理档位项（窄面） */
export interface CordisLlmReasoningEffortInfo {
  /** 稳定档位 id */
  id: string;
  /** 展示名 */
  name: string;
  /** 可选说明 */
  description?: string;
}

/** 官方模型解析信息（resolveModelInfo 返回值窄面） */
export interface CordisLlmResolvedModelInfo {
  /** provider 路由 id */
  provider: string;
  /** 模型 id */
  id: string;
  /** 展示名 */
  name: string;
  /** 可选说明 */
  description?: string;
  /** 输入模态能力（缺省 = 未知；显式缺失 = 负能力） */
  inputModalities?: readonly string[];
  /** 上下文窗口 */
  context?: { contextWindow: number };
  /** 默认输出上限 */
  defaultMaxTokens?: number;
  /** 可选推理档位 */
  reasoning?: {
    efforts: readonly CordisLlmReasoningEffortInfo[];
    defaultEffort?: string;
  };
  /** 中段系统提示处理能力 */
  systemPromptUpdate?: 'in-history';
  /** 中段工具声明变更能力 */
  toolUpdate?: 'in-history' | 'addition-only';
}

/** 官方 GenerateOptions 消费面（provider/model/messages 必填；采样面含 stop 序列） */
export interface CordisLlmStreamOptions {
  /** provider 路由 id */
  provider: string;
  /** 模型 id */
  model: string;
  /** 请求消息列表（官方块数组与来源契约） */
  messages: CordisLlmRequestMessage[];
  /** 顶层系统提示（与消息内系统块等价） */
  system?: string;
  /** 工具声明清单（空则不下发） */
  tools?: CordisLlmToolSchema[];
  /** 工具变更历史（默认不下发） */
  toolHistory?: CordisLlmToolHistory;
  /** 思考档位 */
  reasoningEffort?: string;
  /** 输出上限 */
  maxTokens?: number;
  /** 采样温度 */
  temperature?: number;
  /** 停止序列（生成命中任一字符串即中止，官方 OpenAI stop 等价映射） */
  stop?: string[];
  /** 会话 id */
  sessionId?: string;
  /** 请求用途 */
  purpose?: string;
  /** 中止信号 */
  signal?: AbortSignal;
}

/** 官方 llm 服务 stream 消费面（ctx.llm.stream + 可选精确模型解析） */
export interface CordisLlmStreamSource {
  stream: (options: CordisLlmStreamOptions) => AsyncIterable<CordisLlmStreamChunk>;
  resolveModelInfo?: (
    provider: string,
    model: string,
    signal?: AbortSignal,
  ) => Promise<CordisLlmResolvedModelInfo>;
}

/** stream 源（宿主挂载点注入；进程级单例） */
let streamSource: CordisLlmStreamSource | undefined;

/**
 * 注入官方 llm stream 源（cordisHostServiceMount 挂载 modules.llm 后调用）
 *
 * @param ctx cordis ctx（读取 llm 服务面）
 */
export function setCordisLlmStreamSource(ctx: unknown): void {
  const llm = (ctx as { llm?: { stream?: unknown; resolveModelInfo?: unknown } } | null)?.llm;
  if (!llm || typeof llm.stream !== 'function') {
    streamSource = undefined;
    return;
  }
  const resolveModelInfo =
    typeof llm.resolveModelInfo === 'function'
      ? (llm.resolveModelInfo as NonNullable<CordisLlmStreamSource['resolveModelInfo']>).bind(llm)
      : undefined;
  streamSource = {
    stream: (llm as { stream: CordisLlmStreamSource['stream'] }).stream.bind(llm),
    ...(resolveModelInfo ? { resolveModelInfo } : {}),
  };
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

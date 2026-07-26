// info Claude Agent SDK 流式适配器
// info 将 SDK 流消息（SDKMessage）转换为 UIMessageChunk 格式
// info 支持文本/推理/工具调用/任务事件/压缩事件/usage 提取/截断恢复

import type { UIMessageChunk } from 'ai';
import type {
  SDKMessage,
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
  SDKUserMessage,
  SDKResultMessage,
  SDKStatusMessage,
  SDKToolUseSummaryMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 截断错误检测的最小文本长度（低于此长度不认为是截断）
const MIN_TRUNCATION_LENGTH = 512;

// info 工具输入最大大小（1MB），超过则丢弃并记录错误
const MAX_TOOL_INPUT_SIZE = 1_048_576;

// info 截断错误的特征关键字列表
const TRUNCATION_INDICATORS = [
  'unexpected end of json input',
  'unexpected end of input',
  'unexpected end of string',
  'unexpected eof',
  'end of file',
  'unterminated string',
  'unterminated string constant',
];

// info SDK result usage 类型（从 result 消息提取）
interface SdkUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  // info 推理 token（如模型支持）
  reasoning_tokens?: number;
  // info 输入 token 明细（按缓存状态拆分）
  input_tokens_detail?: {
    text_tokens?: number;
    image_tokens?: number;
    cached_tokens?: number;
  };
}

// info 工具结果内容块类型（SDK 扩展的 tool_result 变体）
interface ToolResultContentBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: Array<{ type: 'text'; text: string } | { type: 'resource'; resource: Record<string, unknown> }>;
  is_error?: boolean;
}

// info 规范化工具结果统一返回类型
// info type: text=纯文本 / error=错误内容 / structured=结构化 JSON
// info content: 标准化后的字符串内容
// info isError: 是否为错误结果
export interface NormalizedToolResult {
  type: 'text' | 'error' | 'structured';
  content: string;
  isError: boolean;
}

// info MCP 工具结果变体
interface McpToolResultContent {
  type: 'mcp_tool_result';
  // info 关联的工具调用 ID（SDK 标准字段，可能缺失）
  tool_use_id?: string;
  server_name?: string;
  tool_name?: string;
  // info 内容可能是字符串、文本块数组或含非文本块（图片/audio/resource）
  content: string | Array<Record<string, unknown>>;
  is_error?: boolean;
}

// info 网页搜索工具结果变体
interface WebSearchToolResultContent {
  type: 'web_search_tool_result';
  // info 关联的工具调用 ID（SDK 标准字段，可能缺失）
  tool_use_id?: string;
  query?: string;
  // info 搜索结果列表（兼容旧格式）
  results?: Array<{ title: string; url: string; snippet: string }>;
  // info SDK 标准内容字段
  content?: unknown;
  total_results?: number;
}

// info 任务事件消息（task_started / task_progress / task_completed / task_updated / task_notification）
interface TaskEventMessage {
  type: 'task_event';
  subtype: 'task_started' | 'task_progress' | 'task_completed' | 'task_updated' | 'task_notification';
  taskId?: string;
  taskName?: string;
  progress?: number;
  total?: number;
  status?: string;
  result?: string;
  // info 任务描述
  description?: string;
  // info 任务摘要
  summary?: string;
  // info 子代理类型
  subagentType?: string;
  // info 任务类型
  taskType?: string;
  // info 工作流名称
  workflowName?: string;
  // info 任务提示词
  prompt?: string;
  // info 是否跳过转录
  skipTranscript?: boolean;
  // info 最近使用的工具名称
  lastToolName?: string;
  // info 输出文件路径
  outputFile?: string;
  // info 错误信息
  error?: string;
  // info 使用量统计
  usage?: { total_tokens?: number; tool_uses?: number; duration_ms?: number };
  // info task_updated 的增量补丁
  patch?: { status?: string; description?: string; error?: string };
  // info 消息唯一标识
  uuid?: string;
  // info 关联的工具调用 ID
  tool_use_id?: string;
}

// info 转换后的 usage 元数据（兼容 UIMessageChunk 的 message-metadata 格式）
export interface ConvertedUsage {
  // info 总输入 token（含缓存）
  promptTokens: number;
  // info 总输出 token
  completionTokens: number;
  // info 推理 token（如模型支持）
  reasoningTokens?: number;
  // info 未缓存输入 token
  noCacheTokens?: number;
  // info 缓存命中读取 token
  cacheReadTokens?: number;
  // info 缓存写入 token
  cacheWriteTokens?: number;
}

// info 工具状态类型
export interface ToolState {
  toolCallId: string;
  toolName: string;
  serverName?: string;
  status: 'pending' | 'running' | 'completed' | 'error';
  input: string;
  accumulatedInput: string;
  output?: string;
  parentToolCallId?: string;
  parentToolName?: string;
  startTime: number;
  endTime?: number;
  isError?: boolean;
  subAgentId?: string;
  // info SDK 块类型（tool_use / mcp_tool_result / web_search_tool_result 等）
  sdkBlockType?: string;
  // info 工具类型（mcp / provider / builtin）
  toolType?: string;
}

// info 响应格式配置（控制输出形态）
// info type: json=累积后整体输出结构化 JSON / text=流式输出文本
export interface ResponseFormatConfig {
  type: 'json' | 'text';
}

// info 流式适配器选项
export interface StreamAdapterOptions {
  // info 会话 ID，用于日志追踪
  sessionId?: string;
  // info MCP 工具元数据映射（fullToolName → { name, description }）
  // info 用于在日志和 UI 中显示友好的工具名称
  mcpToolMetadata?: Map<string, { name: string; description: string }>;
  // info 响应格式配置（JSON 模式会累积文本后整体输出）
  responseFormat?: ResponseFormatConfig;
}

// info Claude Code 流式适配器选项（带完整参数）
// info 扩展 StreamAdapterOptions，提供更严格的类型约束
export interface ClaudeCodeStreamAdapterOptions {
  sessionId: string;
  mcpToolMetadata?: Map<string, { name: string; description: string }>;
}

// info 块回调
export type ChunkCallback = (chunk: UIMessageChunk) => void;

// info 将 SDK usage 转换为兼容 message-metadata 的格式
// info 分离 cacheRead / cacheWrite / noCache 三类输入 token
export function convertClaudeCodeUsage(usage: SdkUsage): ConvertedUsage {
  // info 提取各类 token（缺省为 0）
  const inputTokens = usage.input_tokens ?? 0;
  const outputTokens = usage.output_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const cacheRead = usage.cache_read_input_tokens ?? 0;

  return {
    promptTokens: inputTokens + cacheWrite + cacheRead,
    completionTokens: outputTokens,
    noCacheTokens: inputTokens,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
    reasoningTokens: usage.reasoning_tokens ?? 0,
  };

}

// info 将 SDK result subtype / stopReason 映射为 UIMessageChunk finishReason
// info success → stop, error_max_turns → length, error_during_execution → error
export function mapClaudeCodeFinishReason(subtype?: string, stopReason?: string | null): string {
  // info 优先使用 stopReason（更精确）
  if (stopReason != null) {
    switch (stopReason) {
      case 'end_turn':
        return 'stop';
      case 'max_tokens':
        return 'length';
      case 'stop_sequence':
        return 'stop';
      case 'tool_use':
        return 'tool-calls';
    }
  }

  // info 回退到 subtype
  switch (subtype) {
    case 'success':
      return 'stop';
    case 'error_max_turns':
      return 'length';
    case 'error_during_execution':
      return 'error';
    case undefined:
      return 'stop';
    default:
      return 'other';
  }

}

// info 判断错误是否为截断引起的 JSON 解析错误
// info 仅当错误为 SyntaxError 且缓冲文本足够长时返回 true
export function isClaudeCodeTruncationError(error: unknown, bufferedText: string): boolean {
  const err = error as { name?: string; message?: string } | null;
  // info 检查是否为 SyntaxError
  const isSyntaxError =
    error instanceof SyntaxError ||
    (typeof err?.name === 'string' && err.name.toLowerCase() === 'syntaxerror');

  if (!isSyntaxError || !bufferedText) {
    return false;
  }

  // info 检查错误消息是否包含截断特征
  const message = typeof err?.message === 'string' ? err.message.toLowerCase() : '';
  if (!TRUNCATION_INDICATORS.some((indicator) => message.includes(indicator))) {
    return false;
  }

  // info 缓冲文本必须足够长才认为是截断（而非格式错误）
  return bufferedText.length >= MIN_TRUNCATION_LENGTH;

}

// info 判断工具名是否为子代理工具（Task / Agent）
export function isSubagentToolName(toolName: string): boolean {
  return toolName === 'Task' || toolName === 'Agent';

}

// info 判断值是否为普通对象（非数组、非 null）
function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);

}

// info 将任意值转为字符串（优先 JSON 序列化）
function stringifyJsonValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }

}

// info 从值中提取内容数组（兼容数组本身或含 content 字段的对象）
function getContentArray(value: unknown): unknown[] | undefined {
  if (Array.isArray(value)) return value;
  if (isRecordValue(value) && Array.isArray(value.content)) return value.content;
  return undefined;

}

// info 检查 MCP 工具内容是否包含非文本块（图片/audio/resource）
function hasMcpNonTextContent(value: unknown): boolean {
  const content = getContentArray(value);
  if (!content) return false;

  return content.some((block) => {
    if (!isRecordValue(block)) return false;
    // info 图片和音频块直接判定为非文本
    if (block.type === 'image' || block.type === 'audio') return true;
    // info resource 块含 blob 字段时判定为非文本
    return block.type === 'resource' && isRecordValue(block.resource) && typeof block.resource.blob === 'string';
  });

}

// info 规范化单个 MCP 内容块为标准格式
// info 处理 image / audio / resource（含 blob）等非文本块，规范化为统一结构
export function normalizeMcpContentBlock(block: unknown): Record<string, unknown> {
  // info 已是标准内容块则直接返回
  if (isRecordValue(block) && typeof block.type === 'string') {
    // info 图片块：提取 base64 数据和 MIME 类型
    if (block.type === 'image') {
      const source = block.source;
      if (isRecordValue(source) && source.type === 'base64' && typeof source.data === 'string') {
        return {
          type: 'image',
          data: source.data,
          mimeType: typeof source.media_type === 'string' ? source.media_type : 'image/png',
        };
      }
      // info 非标准 image 块保留原样（便于上层处理）
      return block;
    }

    // info 音频块：提取 base64 数据和 MIME 类型
    if (block.type === 'audio') {
      const source = block.source;
      if (isRecordValue(source) && source.type === 'base64' && typeof source.data === 'string') {
        return {
          type: 'audio',
          data: source.data,
          mimeType: typeof source.media_type === 'string' ? source.media_type : 'audio/mpeg',
        };
      }
      return block;
    }

    // info resource 块：保留 blob 形式，规范化字段
    if (block.type === 'resource' && isRecordValue(block.resource)) {
      const resource = block.resource;
      const blob = typeof resource.blob === 'string' ? resource.blob : undefined;
      return {
        type: 'resource',
        resource: {
          uri: typeof resource.uri === 'string' ? resource.uri : '',
          mimeType: typeof resource.mimeType === 'string' ? resource.mimeType : 'application/octet-stream',
          ...(blob !== undefined ? { blob } : {}),
          ...(typeof resource.text === 'string' ? { text: resource.text } : {}),
        },
      };
    }

    // info 已是标准内容块（text 等）直接返回
    return block;
  }

  if (!isRecordValue(block)) {
    return { type: 'text', text: stringifyJsonValue(block) };
  }

  // info 其他情况转为文本块
  return { type: 'text', text: stringifyJsonValue(block) };

}

// info 规范化 MCP 工具内容数组
function normalizeMcpToolContent(value: unknown): unknown[] {
  const content = getContentArray(value);
  if (content) return content.map(normalizeMcpContentBlock);

  return [{ type: 'text', text: stringifyJsonValue(value) }];

}

// info 将 SDK 任务状态映射为统一状态
function mapTaskStatus(status: string | undefined): string | undefined {
  switch (status) {
    case 'pending':
      return 'pending';
    case 'running':
    case 'paused':
      return 'in_progress';
    case 'completed':
      return 'completed';
    case 'failed':
    case 'killed':
    case 'stopped':
      return 'error';
    default:
      return undefined;
  }

}

// info 流式适配器类
// info 将 SDK 的 SDKMessage 流转换为 UIMessageChunk 流
export class ClaudeCodeStreamAdapter {
  private readonly options: StreamAdapterOptions;
  private textBlockId = 'claude_text';
  private reasoningBlockId = 'claude_reasoning';
  private isInReasoning = false;
  private isInText = false;
  private sid: string;
  // info 累积的文本内容（用于截断恢复判断）
  private accumulatedText = '';
  // info 最近一次 result 的 session_id（用于 resume）
  private lastSessionId: string | undefined;
  // info 块回调引用（用于驱动复用场景）
  private chunkCallback: ChunkCallback | null = null;

  // info MCP 工具元数据映射（fullToolName → { name, description }）
  // info 用于在日志和 UI 中显示友好的工具名称
  private mcpToolMetadata: Map<string, { name: string; description: string }>;

  // info 工具状态 Map（toolCallId → ToolState）
  private toolStates: Map<string, ToolState> = new Map();

  // info 多索引 Map
  // info 按工具名称索引
  private toolStatesByName: Map<string, Set<string>> = new Map();
  // info 按父工具调用 ID 索引
  private toolStatesByParent: Map<string, Set<string>> = new Map();

  // info 事件索引到工具调用 ID 的映射（用于流式事件关联）
  private toolCallIdByIndex: Map<number, string> = new Map();

  // info 已输出的工具结果 ID 集合（避免重复输出）
  private toolResultsEmitted: Set<string> = new Set();

  // info 当前活跃的子代理工具（toolCallId → 启动时间）
  // info 用于在子代理工具内部调用的子工具上自动回退填充 parentToolCallId
  private activeTaskTools: Map<string, { startTime: number }> = new Map();

  // info JSON 模式下是否已通过流式事件输出过 JSON 文本
  private hasStreamedJson = false;

  // info 响应格式配置引用（控制 JSON 模式行为）
  private responseFormat: ResponseFormatConfig | undefined;

  constructor(options?: StreamAdapterOptions) {
    this.options = options ?? {};
    this.sid = options?.sessionId ?? 'unknown';
    this.mcpToolMetadata = options?.mcpToolMetadata ?? new Map();
    this.responseFormat = options?.responseFormat;
  }

  // info 处理单条 SDK 消息，生成 UIMessageChunk 列表
  processMessage(message: SDKMessage, onChunk: ChunkCallback): void {
    switch (message.type) {
      case 'assistant':
        this.processAssistantMessage(message, onChunk);
        break;
      case 'stream_event':
        this.processPartialMessage(message, onChunk);
        break;
      case 'user':
        this.processUserMessage(message, onChunk);
        break;
      case 'result':
        this.processResultMessage(message, onChunk);
        break;
      case 'system':
        this.processSystemMessage(message, onChunk);
        break;
      case 'tool_use_summary':
        this.processToolUseSummary(message, onChunk);
        break;
      default:
        // info 尝试处理未知消息类型（task_event, tool_result 变体等）
        this.tryProcessUnknownMessage(message, onChunk);
        break;
    }
  }

  // info 处理 assistant 消息（完整消息块）
  private processAssistantMessage(message: SDKAssistantMessage, onChunk: ChunkCallback): void {
    const { message: betaMessage } = message;

    if (!betaMessage?.content) {
      return;
    }

    for (const block of betaMessage.content) {
      if (block.type === 'text') {
        // info 文本块：JSON 模式下仅累积，不输出流式文本
        if (this.responseFormat?.type === 'json') {
          if (block.text) {
            this.accumulatedText += block.text;
          }
          continue;
        }
        // info 普通文本模式：流式输出
        if (!this.isInText) {
          this.isInText = true;
          onChunk({
            type: 'text-start',
            id: this.textBlockId,
          } as UIMessageChunk);
        }
        if (block.text) {
          // info 累积文本内容（用于截断恢复判断）
          this.accumulatedText += block.text;
          onChunk({
            type: 'text-delta',
            id: this.textBlockId,
            delta: block.text,
          } as UIMessageChunk);
        }
        onChunk({
          type: 'text-end',
          id: this.textBlockId,
        } as UIMessageChunk);
        this.isInText = false;
      } else if (block.type === 'thinking') {
        // info 推理/思考块
        if (!this.isInReasoning) {
          this.isInReasoning = true;
          onChunk({
            type: 'reasoning-start',
            id: this.reasoningBlockId,
          } as UIMessageChunk);
        }
        if ('thinking' in block && typeof (block as { thinking: string }).thinking === 'string') {
          onChunk({
            type: 'reasoning-delta',
            id: this.reasoningBlockId,
            delta: (block as { thinking: string }).thinking,
          } as UIMessageChunk);
        }
        // info 如果 thinking 块包含 signature，标记推理结束
        if ('signature' in block) {
          onChunk({
            type: 'reasoning-end',
            id: this.reasoningBlockId,
          } as UIMessageChunk);
          this.isInReasoning = false;
        }
      } else if (block.type === 'tool_use') {
        // info 工具调用块
        const toolCallId = block.id ?? `tool_${Date.now()}`;
        const inputJson = JSON.stringify(block.input);

        // info 解析 MCP 服务器名称及工具类型
        const normalizedName = this.normalizeMcpToolName(block.name);
        const isSubagent = isSubagentToolName(block.name);
        const toolType: string = normalizedName.serverName ? 'mcp' : isSubagent ? 'subagent' : 'builtin';

        // info 解析父工具调用 ID
        // info 子代理工具本身无父 ID，但其内部调用的子工具可回退到当前唯一的活跃子代理
        const parentToolCallId = isSubagent
          ? undefined
          : this.getFallbackParentId();

        // info 创建工具状态
        this.addToolState({
          toolCallId,
          toolName: normalizedName.toolName,
          serverName: normalizedName.serverName || undefined,
          status: 'pending',
          input: inputJson,
          accumulatedInput: inputJson,
          startTime: Date.now(),
          sdkBlockType: 'tool_use',
          toolType,
          parentToolCallId,
        });

        // info 子代理工具登记到活跃任务集合
        if (isSubagent) {
          this.activeTaskTools.set(toolCallId, { startTime: Date.now() });
        }

        // info 序列化工具输入并检查大小限制
        if (inputJson.length > MAX_TOOL_INPUT_SIZE) {
          logger.error('[ClaudeCodeStreamAdapter] 工具输入超过大小限制', {
            toolName: block.name,
            inputSize: inputJson.length,
            maxSize: MAX_TOOL_INPUT_SIZE,
          });
          // info 超限时发送错误块而非丢弃
          onChunk({
            type: 'error',
            id: this.textBlockId,
            error: {
              name: 'ToolInputTooLarge',
              message: `工具 ${block.name} 输入超过 ${MAX_TOOL_INPUT_SIZE} 字节限制`,
              stack: undefined,
            },
          } as unknown as UIMessageChunk);
        } else {
          onChunk({
            type: 'tool-call-begin',
            id: toolCallId,
            toolName: block.name,
            args: inputJson,
          } as unknown as UIMessageChunk);
        }
      }
    }

    // info 如果消息有错误，发送错误块
    if (message.error) {
      onChunk({
        type: 'error',
        id: this.textBlockId,
        error: {
          name: 'SDKError',
          message: message.error,
          stack: undefined,
        },
      } as unknown as UIMessageChunk);
    }
  }

  // info 处理部分消息（流式事件）
  private processPartialMessage(message: SDKPartialAssistantMessage, onChunk: ChunkCallback): void {
    const event = message.event;

    if (!event) {
      return;
    }

    try {
      switch (event.type) {
        case 'content_block_start': {
          const block = event.content_block;
          if (block.type === 'text') {
            // info JSON 模式下不输出 text-start，仅占用 ID（后续累积）
            if (this.responseFormat?.type === 'json') {
              this.textBlockId = `claude_text_${event.index ?? 0}`;
              this.isInText = false;
            } else {
              this.isInText = true;
              this.textBlockId = `claude_text_${event.index ?? 0}`;
              onChunk({
                type: 'text-start',
                id: this.textBlockId,
              } as UIMessageChunk);
            }
          } else if (block.type === 'thinking') {
            this.isInReasoning = true;
            this.reasoningBlockId = `claude_reasoning_${event.index ?? 0}`;
            onChunk({
              type: 'reasoning-start',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
          } else if (block.type === 'tool_use') {
            const toolCallId = block.id ?? `tool_${event.index ?? Date.now()}`;
            // info 记录事件索引到工具调用 ID 的映射
            if (event.index !== undefined) {
              this.toolCallIdByIndex.set(event.index, toolCallId);
            }
            // info 解析工具元数据与父子关系
            const normalizedName = this.normalizeMcpToolName(block.name);
            const isSubagent = isSubagentToolName(block.name);
            const toolType: string = normalizedName.serverName ? 'mcp' : isSubagent ? 'subagent' : 'builtin';
            const parentToolCallId = isSubagent
              ? undefined
              : this.getFallbackParentId();
            // info 创建工具状态
            this.addToolState({
              toolCallId,
              toolName: normalizedName.toolName,
              serverName: normalizedName.serverName || undefined,
              status: 'pending',
              input: JSON.stringify(block.input),
              accumulatedInput: JSON.stringify(block.input),
              startTime: Date.now(),
              sdkBlockType: 'tool_use',
              toolType,
              parentToolCallId,
            });
            // info 子代理工具登记到活跃任务集合
            if (isSubagent) {
              this.activeTaskTools.set(toolCallId, { startTime: Date.now() });
            }
            onChunk({
              type: 'tool-call-begin',
              id: toolCallId,
              toolName: block.name,
              args: JSON.stringify(block.input),
            } as unknown as UIMessageChunk);
          }
          break;
        }

        case 'content_block_delta': {
          const delta = event.delta;
          if (delta.type === 'text_delta') {
            // info 累积流式文本（用于截断恢复判断与 JSON 模式整体输出）
            this.accumulatedText += delta.text;
            // info JSON 模式下仅累积，不输出流式文本
            if (this.responseFormat?.type !== 'json') {
              onChunk({
                type: 'text-delta',
                id: this.textBlockId,
                delta: delta.text,
              } as UIMessageChunk);
            }
          } else if (delta.type === 'thinking_delta') {
            onChunk({
              type: 'reasoning-delta',
              id: this.reasoningBlockId,
              delta: delta.thinking,
            } as UIMessageChunk);
          } else if (delta.type === 'signature_delta') {
            // info signature delta 标记推理结束
            onChunk({
              type: 'reasoning-end',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
            this.isInReasoning = false;
          } else if (delta.type === 'input_json_delta') {
            // info 工具调用参数增量
            // info 累积工具输入
            const toolCallId = this.toolCallIdByIndex.get(event.index);
            if (toolCallId) {
              const state = this.toolStates.get(toolCallId);
              if (state) {
                state.accumulatedInput += delta.partial_json ?? '';
                state.input = state.accumulatedInput;
              }
            }
            // info JSON 响应格式下，input_json_delta 视为结构化输出文本流
            if (this.responseFormat?.type === 'json') {
              if (!this.isInText) {
                this.isInText = true;
                this.textBlockId = `claude_text_${event.index ?? 0}`;
                onChunk({
                  type: 'text-start',
                  id: this.textBlockId,
                } as UIMessageChunk);
              }
              if (delta.partial_json) {
                this.hasStreamedJson = true;
                onChunk({
                  type: 'text-delta',
                  id: this.textBlockId,
                  delta: delta.partial_json,
                } as UIMessageChunk);
              }
            } else {
              onChunk({
                type: 'tool-call-delta',
                id: `tool_${event.index ?? Date.now()}`,
                delta: delta.partial_json,
              } as unknown as UIMessageChunk);
            }
          }
          break;
        }

        case 'content_block_stop': {
          if (this.isInText) {
            onChunk({
              type: 'text-end',
              id: this.textBlockId,
            } as UIMessageChunk);
            this.isInText = false;
          }
          if (this.isInReasoning) {
            onChunk({
              type: 'reasoning-end',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
            this.isInReasoning = false;
          }
          // info 更新工具状态为运行中（输入已接收完毕，等待结果）
          const toolCallId = this.toolCallIdByIndex.get(event.index);
          if (toolCallId) {
            const state = this.toolStates.get(toolCallId);
            if (state && state.status === 'pending') {
              state.status = 'running';
            }
          }
          break;
        }

        case 'message_delta': {
          // info 消息级别的 delta（如 stop_reason、usage 等）
          if (this.isInText) {
            onChunk({
              type: 'text-end',
              id: this.textBlockId,
            } as UIMessageChunk);
            this.isInText = false;
          }
          if (this.isInReasoning) {
            onChunk({
              type: 'reasoning-end',
              id: this.reasoningBlockId,
            } as UIMessageChunk);
            this.isInReasoning = false;
          }
          break;
        }

        case 'message_start':
        case 'message_stop':
          // info 忽略生命周期事件
          break;

        default:
          // info 未知事件类型，忽略
          break;
      }
    } catch (error) {
      logger.error('[ClaudeCodeStreamAdapter] 处理流式事件失败', {
        eventType: event.type,
        error,
      });
    }
  }

  // info 处理 user 消息（完整用户消息，非流式）
  private processUserMessage(message: SDKUserMessage, onChunk: ChunkCallback): void {
    // info SDKUserMessage 的 content 可能在 message.message?.content 或 message.content
    const msg = message as unknown as { message?: { content?: unknown }; content?: unknown };
    const rawContent = msg.message?.content ?? msg.content;
    if (!rawContent || !Array.isArray(rawContent)) {
      return;
    }

    for (const block of rawContent) {
      if (block.type === 'text') {
        onChunk({
          type: 'text-delta',
          delta: block.text ?? '',
        } as UIMessageChunk);
      } else if (block.type === 'image' || block.type === 'image_url') {
        onChunk({
          type: 'image',
          data: block,
        } as unknown as UIMessageChunk);
      }
    }
  }

  // info 获取工具使用元数据
  private getToolUseMetadata(
    toolName: string,
    toolInput: Record<string, unknown>,
  ): { name: string; input: Record<string, unknown> } | undefined {
    if (!toolName) {
      return undefined;
    }
    return {
      name: toolName,
      input: toolInput,
    };
  }

  // info 合并 MCP 工具显示元数据
  private mergeToolDisplayMetadata(
    toolName: string,
    metadata?: Record<string, { serverId: string; serverName: string; name: string; description: string }>,
  ): { toolName: string; serverName?: string; description?: string } {
    if (!metadata || !toolName) {
      return { toolName };
    }
    const entry = metadata[toolName];
    if (!entry) {
      return { toolName };
    }
    return {
      toolName: entry.name,
      serverName: entry.serverName,
      description: entry.description,
    };
  }

  // info 处理 result 消息
  // info 提取 usage 元数据并精确映射 finishReason
  private processResultMessage(message: SDKResultMessage, onChunk: ChunkCallback): void {
    // info 记录 session_id（用于 resume 续接）
    const msgRecord = message as unknown as Record<string, unknown>;
    if (typeof msgRecord.session_id === 'string') {
      this.lastSessionId = msgRecord.session_id;
    }

    // info 确保所有活动块已关闭
    if (this.isInText) {
      onChunk({
        type: 'text-end',
        id: this.textBlockId,
      } as UIMessageChunk);
      this.isInText = false;
    }
    if (this.isInReasoning) {
      onChunk({
        type: 'reasoning-end',
        id: this.reasoningBlockId,
      } as UIMessageChunk);
      this.isInReasoning = false;
    }

    // info JSON 响应格式处理：优先使用 SDK 的 structured_output 整体输出
    // info 若已通过 input_json_delta 流式输出，则无需重复输出
    if (this.responseFormat?.type === 'json') {
      const structuredOutput = msgRecord.structured_output;
      const alreadyStreamedJson = this.hasStreamedJson;
      if (alreadyStreamedJson) {
        // info 已流式输出过 JSON，只需关闭文本块（若处于打开状态）
        if (this.isInText) {
          onChunk({ type: 'text-end', id: this.textBlockId } as UIMessageChunk);
          this.isInText = false;
        }
      } else if (structuredOutput !== undefined && structuredOutput !== null) {
        // info 未流式输出且有 structured_output，整体一次性输出
        const jsonTextId = `claude_json_${Date.now()}`;
        const jsonText = stringifyJsonValue(structuredOutput);
        onChunk({ type: 'text-start', id: jsonTextId } as UIMessageChunk);
        onChunk({ type: 'text-delta', id: jsonTextId, delta: jsonText } as UIMessageChunk);
        onChunk({ type: 'text-end', id: jsonTextId } as UIMessageChunk);
      } else if (this.accumulatedText) {
        // info 无 structured_output 但有累积文本，作为 JSON 文本整体输出
        const fallbackTextId = `claude_json_fallback_${Date.now()}`;
        onChunk({ type: 'text-start', id: fallbackTextId } as UIMessageChunk);
        onChunk({ type: 'text-delta', id: fallbackTextId, delta: this.accumulatedText } as UIMessageChunk);
        onChunk({ type: 'text-end', id: fallbackTextId } as UIMessageChunk);
      }
    }

    // info 提取 usage 元数据并发送 message-metadata 块
    const usage = msgRecord.usage as SdkUsage | undefined;
    if (usage) {
      const converted = convertClaudeCodeUsage(usage);
      onChunk({
        type: 'message-metadata',
        id: this.textBlockId,
        messageMetadata: {
          promptTokens: converted.promptTokens,
          completionTokens: converted.completionTokens,
          ...(converted.cacheReadTokens !== undefined ? { cacheReadTokens: converted.cacheReadTokens } : {}),
          ...(converted.cacheWriteTokens !== undefined ? { cacheWriteTokens: converted.cacheWriteTokens } : {}),
          ...(converted.noCacheTokens !== undefined ? { noCacheTokens: converted.noCacheTokens } : {}),
        },
      } as unknown as UIMessageChunk);
    }

    if (message.subtype === 'success') {
      // info 使用精确的 finishReason 映射（优先 stopReason）
      const stopReason = msgRecord.stop_reason as string | null | undefined;
      const finishReason = mapClaudeCodeFinishReason(message.subtype, stopReason);
      onChunk({
        type: 'finish',
        id: this.textBlockId,
        finishReason,
      } as unknown as UIMessageChunk);
    } else {
      // info 错误结果
      onChunk({
        type: 'error',
        id: this.textBlockId,
        error: {
          name: 'QueryError',
          message: message.errors?.join('; ') ?? 'Query failed',
          stack: undefined,
        },
      } as unknown as UIMessageChunk);
    }
  }

  // info 处理 system 消息（含压缩事件、steer 边界、thinking_tokens 等）
  private processSystemMessage(message: SDKStatusMessage | SDKMessage, onChunk: ChunkCallback): void {
    const msg = message as Record<string, unknown>;

    // info 压缩事件处理：compacting 状态表示上下文压缩已开始
    if (msg.subtype === 'status' && (msg as Record<string, unknown>).status === 'compacting') {
      logger.info('[ClaudeCodeStreamAdapter] 上下文压缩已开始（compacting）', {
        sessionId: this.sid,
      });
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'compacting',
      } as unknown as UIMessageChunk);
      return;
    }

    // info 压缩事件处理：compact_result 表示压缩完成或失败
    if (msg.subtype === 'status' && (msg as Record<string, unknown>).compact_result !== undefined) {
      const compactResult = (msg as Record<string, unknown>).compact_result as string;
      const compactError = (msg as Record<string, unknown>).compact_error as string | undefined;

      if (compactResult === 'failed' || compactError) {
        logger.warn('[ClaudeCodeStreamAdapter] 上下文压缩失败', {
          sessionId: this.sid,
          error: compactError ?? '未知错误',
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'compaction-error',
          data: { error: compactError ?? 'Compaction failed' },
        } as unknown as UIMessageChunk);
      } else if (compactResult === 'success') {
        logger.info('[ClaudeCodeStreamAdapter] 上下文压缩完成', {
          sessionId: this.sid,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'compaction-complete',
        } as unknown as UIMessageChunk);
      }
      return;
    }

    if (msg.subtype === 'status') {
      const statusMsg = message as SDKStatusMessage;
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: statusMsg.status,
      } as unknown as UIMessageChunk);
      return;
    }

    // info 压缩事件处理：compact_boundary 表示上下文压缩完成（含锚点数据）
    if (msg.subtype === 'compact_boundary') {
      const compactMetadata = (msg as Record<string, unknown>).compact_metadata as Record<string, unknown> | undefined;
      const trigger = compactMetadata?.trigger as string | undefined;
      const preTokens = compactMetadata?.pre_tokens as number | undefined;
      const postTokens = compactMetadata?.post_tokens as number | undefined;
      const durationMs = compactMetadata?.duration_ms as number | undefined;

      logger.info('[ClaudeCodeStreamAdapter] 上下文压缩完成（compact_boundary）', {
        sessionId: this.sid,
        trigger,
        preTokens,
        postTokens,
        durationMs,
      });

      // info 发送状态通知，包含压缩锚点数据
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'context-compacted',
        data: {
          trigger: trigger ?? 'auto',
          completedAt: new Date().toISOString(),
          preTokens,
          postTokens,
          durationMs,
        },
      } as unknown as UIMessageChunk);
      return;
    }

    // info steer 边界事件：表示模型在 steer 注入后调整了上下文
    if (msg.subtype === 'steer_boundary') {
      logger.info('[ClaudeCodeStreamAdapter] steer 边界事件', {
        sessionId: this.sid,
      });
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'steer-boundary',
      } as unknown as UIMessageChunk);
      return;
    }

    // info 处理 thinking_tokens 子类型
    // info 将 SDK 的推理 token 估算转换为 thinking 块
    if (msg.subtype === 'thinking_tokens' || msg.thinking_tokens !== undefined) {
      const thinkingTokens = (msg as Record<string, unknown>).thinking_tokens as
        | { budget?: number; used?: number; estimated?: number }
        | undefined;
      if (thinkingTokens) {
        const thinkingChunk = {
          type: 'thinking',
          delta: JSON.stringify(thinkingTokens),
          data: {
            budget: thinkingTokens.budget,
            used: thinkingTokens.used,
            estimated: thinkingTokens.estimated,
          },
        } as unknown as UIMessageChunk;
        onChunk(thinkingChunk);
        logger.info('[ClaudeCodeStreamAdapter] 处理 thinking_tokens 事件', {
          thinkingTokens,
        });
      }
      return;
    }

    // info progress 事件：长时间运行操作的进度更新
    if (msg.subtype === 'progress') {
      const progress = msg.progress as number | undefined;
      const total = msg.total as number | undefined;
      const description = msg.description as string | undefined;
      onChunk({
        type: 'status',
        id: this.textBlockId,
        status: 'progress',
        data: { progress, total, description },
      } as unknown as UIMessageChunk);
      return;
    }

    // info init 子类型：记录会话初始化并报告 MCP 服务器连接问题
    if (msg.subtype === 'init') {
      // info 检查 mcp_servers 字段，输出连接失败或需要认证的警告
      const mcpServers = msg.mcp_servers as Array<{ name?: string; status?: string; error?: string }> | undefined;
      this.logMcpConnectionIssues(mcpServers);
      logger.info('[ClaudeCodeStreamAdapter] SDK 会话已初始化', {
        sessionId: this.sid,
      });
    }
  }

  // info 处理 tool_use_summary 消息
  private processToolUseSummary(message: SDKToolUseSummaryMessage, onChunk: ChunkCallback): void {
    onChunk({
      type: 'tool-result',
      id: `summary_${Date.now()}`,
      toolName: 'tool_use_summary',
      result: message.summary,
    } as unknown as UIMessageChunk);
  }

  // info 处理 task_event 消息（task_started / task_progress / task_completed / task_updated / task_notification）
  private processTaskEventMessage(message: TaskEventMessage, onChunk: ChunkCallback): void {
    const {
      subtype,
      taskId,
      taskName,
      progress,
      total,
      status,
      result,
      description,
      summary,
      subagentType,
      taskType,
      workflowName,
      prompt,
      skipTranscript,
      lastToolName,
      outputFile,
      error,
      usage,
      patch,
      uuid,
      tool_use_id,
    } = message;

    // info 任务使用量统计
    const taskUsage = usage
      ? {
          totalTokens: usage.total_tokens,
          toolUses: usage.tool_uses,
          durationMs: usage.duration_ms,
        }
      : undefined;

    // info 消息唯一标识（用于 chunk ID 去重）
    const eventUuid = uuid ?? taskId ?? '';

    switch (subtype) {
      case 'task_started':
        logger.info('[ClaudeCodeStreamAdapter] 子任务已启动', {
          sessionId: this.sid,
          taskId,
          taskName,
          subagentType,
          workflowName,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-started',
          data: {
            taskId,
            taskName,
            event: 'started',
            status: 'in_progress',
            title: description,
            activeText: description,
            description,
            subagentType,
            taskType,
            workflowName,
            prompt,
            skipTranscript: skipTranscript === true,
            toolUseId: tool_use_id,
          },
        } as unknown as UIMessageChunk);
        break;

      case 'task_progress':
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-progress',
          data: {
            taskId,
            taskName,
            event: 'progress',
            status: 'in_progress',
            progress,
            total,
            title: summary ?? description,
            activeText: description,
            description,
            summary,
            subagentType,
            lastToolName,
            statusText: status,
            usage: taskUsage,
            toolUseId: tool_use_id,
          },
        } as unknown as UIMessageChunk);
        break;

      case 'task_completed':
        logger.info('[ClaudeCodeStreamAdapter] 子任务已完成', {
          sessionId: this.sid,
          taskId,
          taskName,
          result: result ? result.slice(0, 100) : undefined,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-completed',
          data: {
            taskId,
            taskName,
            event: 'completed',
            status: 'completed',
            result,
            toolUseId: tool_use_id,
          },
        } as unknown as UIMessageChunk);
        break;

      case 'task_updated': {
        // info task_updated 使用 patch 字段传递增量更新
        const patchStatus = patch?.status;
        const mappedStatus = mapTaskStatus(patchStatus);
        logger.info('[ClaudeCodeStreamAdapter] 子任务已更新', {
          sessionId: this.sid,
          taskId,
          taskName,
          patchStatus,
          mappedStatus,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-updated',
          data: {
            taskId,
            taskName,
            event: 'updated',
            status: mappedStatus,
            title: patch?.description,
            activeText: mappedStatus === 'in_progress' ? patch?.description : undefined,
            description: patch?.description,
            error: patch?.error ?? error,
            toolUseId: tool_use_id,
          },
        } as unknown as UIMessageChunk);
        break;
      }

      case 'task_notification': {
        // info task_notification 传递任务通知（含摘要、输出文件等）
        const mappedStatus = mapTaskStatus(status);
        logger.info('[ClaudeCodeStreamAdapter] 子任务通知', {
          sessionId: this.sid,
          taskId,
          taskName,
          status,
          mappedStatus,
        });
        onChunk({
          type: 'status',
          id: this.textBlockId,
          status: 'task-notification',
          data: {
            taskId,
            taskName,
            event: 'notification',
            status: mappedStatus,
            title: summary,
            summary,
            outputFile,
            skipTranscript: skipTranscript === true,
            usage: taskUsage,
            toolUseId: tool_use_id,
          },
        } as unknown as UIMessageChunk);
        break;
      }
    }

    // info 记录事件 UUID 用于追踪
    if (eventUuid) {
      logger.debug('[ClaudeCodeStreamAdapter] 任务事件已处理', {
        subtype,
        eventUuid,
      });
    }
  }

  // info 尝试处理未知消息类型
  // info 检查消息是否包含 tool_result 变体、MCP/web_search 工具结果或 task_event
  private tryProcessUnknownMessage(message: SDKMessage, onChunk: ChunkCallback): void {
    const msg = message as unknown as Record<string, unknown>;

    // info 检查是否为 task_event（task_started / task_progress / task_completed / task_updated / task_notification）
    if (msg.type === 'task_event') {
      this.processTaskEventMessage(message as unknown as TaskEventMessage, onChunk);
      return;
    }

    // info 检查是否为 tool_result 变体（标准工具结果）
    if (msg.type === 'tool_result' || (msg.content && Array.isArray(msg.content) && msg.content.some((c: unknown) => (c as Record<string, unknown>)?.type === 'tool_result'))) {
      const content = msg.content as Array<Record<string, unknown>> | undefined;
      const toolResultContent = content?.find((c) => c.type === 'tool_result') as ToolResultContentBlock | undefined;
      if (toolResultContent) {
        const toolCallId = toolResultContent.tool_use_id;
        // info 跳过已输出的工具结果
        if (this.toolResultsEmitted.has(toolCallId)) {
          return;
        }
        // info 规范化工具结果内容为统一结构化格式
        const normalized = this.normalizeToolResult(toolResultContent.content);
        const rawResult = typeof toolResultContent.content === 'string'
          ? toolResultContent.content
          : stringifyJsonValue(toolResultContent.content);
        // info 合并内容级错误检测与对象级 is_error 标志
        const isError = normalized.isError || this.isToolResultError(toolResultContent);
        // info 更新工具状态
        const state = this.toolStates.get(toolCallId);
        if (state) {
          state.status = isError ? 'error' : 'completed';
          state.output = rawResult;
          state.endTime = Date.now();
          state.isError = isError;
        }
        // info 构建工具元数据
        const providerMetadata = this.buildToolProviderMetadata(state, {
          rawResult,
          sdkBlockType: 'tool_result',
        });
        // info 根据是否出错输出对应 chunk
        if (isError) {
          onChunk({
            type: 'tool-output-error',
            toolCallId,
            errorText: normalized.content,
            providerExecuted: true,
            providerMetadata,
          } as unknown as UIMessageChunk);
        } else {
          onChunk({
            type: 'tool-output-available',
            toolCallId,
            output: normalized.content,
            providerExecuted: true,
            providerMetadata,
          } as unknown as UIMessageChunk);
        }
        this.toolResultsEmitted.add(toolCallId);
        return;
      }
    }

    // info 检查是否为 MCP 工具结果（含非文本内容规范化）
    if (msg.type === 'mcp_tool_result') {
      const mcpResult = msg as unknown as McpToolResultContent;
      // info 解析工具调用 ID（优先使用 tool_use_id，否则按工具名查找）
      const toolCallId = this.resolveMcpToolCallId(mcpResult);
      if (toolCallId && this.toolResultsEmitted.has(toolCallId)) {
        return;
      }
      // info 规范化 MCP 工具内容（含非文本内容处理）
      const normalized = this.normalizeMcpToolResult(mcpResult);
      const rawResult = typeof mcpResult.content === 'string'
        ? mcpResult.content
        : stringifyJsonValue(mcpResult.content);
      // info 合并内容级错误检测与对象级 is_error 标志
      const isError = normalized.isError || mcpResult.is_error === true;
      // info 更新工具状态（按工具名称查找最近的一个未完成状态）
      const statesByName = this.getToolStatesByName(mcpResult.tool_name ?? '');
      const pendingState = statesByName.find((s) => s.status === 'pending' || s.status === 'running');
      if (pendingState) {
        pendingState.status = isError ? 'error' : 'completed';
        pendingState.output = rawResult;
        pendingState.endTime = Date.now();
        pendingState.isError = isError;
        // info 补充 MCP 工具元数据
        pendingState.sdkBlockType = 'mcp_tool_result';
        pendingState.toolType = 'mcp';
        if (mcpResult.server_name && !pendingState.serverName) {
          pendingState.serverName = mcpResult.server_name;
        }
      }
      // info 构建工具元数据
      const state = toolCallId ? this.toolStates.get(toolCallId) : undefined;
      const providerMetadata = this.buildToolProviderMetadata(state ?? pendingState, {
        rawResult,
        serverName: mcpResult.server_name,
        sdkBlockType: 'mcp_tool_result',
        // info state 缺失时默认 MCP 工具类型
        toolType: (state ?? pendingState)?.toolType ?? 'mcp',
      });
      const resolvedToolCallId = toolCallId ?? `mcp_${mcpResult.tool_name ?? 'unknown'}_${Date.now()}`;
      // info 根据是否出错输出对应 chunk
      if (isError) {
        onChunk({
          type: 'tool-output-error',
          toolCallId: resolvedToolCallId,
          errorText: normalized.content,
          providerExecuted: true,
          providerMetadata,
        } as unknown as UIMessageChunk);
      } else {
        onChunk({
          type: 'tool-output-available',
          toolCallId: resolvedToolCallId,
          output: normalized.content,
          providerExecuted: true,
          providerMetadata,
        } as unknown as UIMessageChunk);
      }
      if (toolCallId) {
        this.toolResultsEmitted.add(toolCallId);
      }
      return;
    }

    // info 检查是否为网页搜索工具结果
    if (msg.type === 'web_search_tool_result') {
      const webResult = msg as unknown as WebSearchToolResultContent;
      // info 解析工具调用 ID
      const toolCallId = webResult.tool_use_id ?? `web_search_${Date.now()}`;
      if (this.toolResultsEmitted.has(toolCallId)) {
        return;
      }
      // info 规范化搜索结果内容为统一结构化格式
      const normalized = this.normalizeWebSearchResult(webResult);
      // info 更新工具状态
      const state = this.toolStates.get(toolCallId);
      if (state) {
        state.status = 'completed';
        state.output = normalized.content;
        state.endTime = Date.now();
        state.sdkBlockType = 'web_search_tool_result';
      }
      // info 构建工具元数据
      const providerMetadata = this.buildToolProviderMetadata(state, {
        sdkBlockType: 'web_search_tool_result',
      });
      onChunk({
        type: 'tool-output-available',
        toolCallId,
        output: normalized.content,
        providerExecuted: true,
        providerMetadata,
      } as unknown as UIMessageChunk);
      this.toolResultsEmitted.add(toolCallId);
      return;
    }

    // info 检查是否为 thinking_tokens 事件
    if (msg.type === 'thinking_tokens') {
      const tokens = msg.tokens as number | undefined;
      onChunk({
        type: 'status',
        status: 'thinking',
        data: { tokens },
      } as unknown as UIMessageChunk);
      return;
    }

    // info 未知消息类型，静默忽略
    logger.debug('[ClaudeCodeStreamAdapter] 忽略未知消息类型', {
      sessionId: this.sid,
      type: msg.type,
    });
  }

  // info 获取最近一次 result 的 session_id（用于 resume 续接）
  getLastSessionId(): string | undefined {
    return this.lastSessionId;

  }

  // info 获取累积的文本内容（用于截断恢复判断）
  getAccumulatedText(): string {
    return this.accumulatedText;

  }

  // info 处理截断错误
  // info 当查询循环遇到 JSON 解析错误时，判断是否为输出截断导致
  // info 返回 true 表示已处理（发送已累积的文本并优雅结束）
  handleTruncationError(error: unknown, onChunk: ChunkCallback): boolean {
    if (!isClaudeCodeTruncationError(error, this.accumulatedText)) {
      return false;
    }

    logger.warn('[ClaudeCodeStreamAdapter] 检测到输出截断，发送已累积文本', {
      sessionId: this.sid,
      textLength: this.accumulatedText.length,
    });

    // info 关闭可能未关闭的文本块
    if (this.isInText) {
      onChunk({
        type: 'text-end',
        id: this.textBlockId,
      } as UIMessageChunk);
      this.isInText = false;
    }

    // info 关闭可能未关闭的推理块
    if (this.isInReasoning) {
      onChunk({
        type: 'reasoning-end',
        id: this.reasoningBlockId,
      } as UIMessageChunk);
      this.isInReasoning = false;
    }

    // info 发送 length 类型的 finish（输出达到长度限制）
    onChunk({
      type: 'finish',
      id: this.textBlockId,
      finishReason: 'length',
    } as unknown as UIMessageChunk);

    return true;
  }

  // info 重置内部状态
  reset(): void {
    this.isInReasoning = false;
    this.isInText = false;
    this.textBlockId = 'claude_text';
    this.reasoningBlockId = 'claude_reasoning';
    this.accumulatedText = '';
    this.lastSessionId = undefined;
    // info 清除工具状态
    this.toolStates.clear();
    this.toolStatesByName.clear();
    this.toolStatesByParent.clear();
    this.toolCallIdByIndex.clear();
    // info 清除已输出工具结果集合
    this.toolResultsEmitted.clear();
    // info 清除子代理活跃任务集合
    this.activeTaskTools.clear();
    // info 清除 JSON 流式输出标记
    this.hasStreamedJson = false;
  }

  // info 添加工具状态并更新多索引 Map
  private addToolState(state: ToolState): void {
    this.toolStates.set(state.toolCallId, state);

    // info 更新按工具名称索引
    let byName = this.toolStatesByName.get(state.toolName);
    if (!byName) {
      byName = new Set();
      this.toolStatesByName.set(state.toolName, byName);
    }
    byName.add(state.toolCallId);

    // info 更新按父工具调用 ID 索引
    if (state.parentToolCallId) {
      let byParent = this.toolStatesByParent.get(state.parentToolCallId);
      if (!byParent) {
        byParent = new Set();
        this.toolStatesByParent.set(state.parentToolCallId, byParent);
      }
      byParent.add(state.toolCallId);
    }
  }

  // info 获取指定工具调用 ID 的状态
  getToolState(toolCallId: string): ToolState | undefined {
    return this.toolStates.get(toolCallId);
  }

  // info 获取指定工具名称的所有状态
  getToolStatesByName(toolName: string): ToolState[] {
    const ids = this.toolStatesByName.get(toolName);
    if (!ids) {
      return [];
    }
    return Array.from(ids)
      .map((id) => this.toolStates.get(id))
      .filter((s): s is ToolState => s !== undefined);
  }

  // info 获取指定父调用的所有子工具状态
  getToolStatesByParent(parentToolCallId: string): ToolState[] {
    const ids = this.toolStatesByParent.get(parentToolCallId);
    if (!ids) {
      return [];
    }
    return Array.from(ids)
      .map((id) => this.toolStates.get(id))
      .filter((s): s is ToolState => s !== undefined);
  }

  // info 获取所有工具状态
  getAllToolStates(): ToolState[] {
    return Array.from(this.toolStates.values());
  }

  // info 清除所有工具状态
  clearToolStates(): void {
    this.toolStates.clear();
    this.toolStatesByName.clear();
    this.toolStatesByParent.clear();
    this.toolCallIdByIndex.clear();
    // info 清除已输出工具结果集合
    this.toolResultsEmitted.clear();
    // info 清除子代理活跃任务集合
    this.activeTaskTools.clear();
  }

  // info 规范化工具结果内容为统一结构化格式
  // info 字符串尝试 JSON 解析判定 text/structured；数组提取文本或转为结构化；对象检测错误类型
  normalizeToolResult(content: unknown): NormalizedToolResult {
    // info 字符串内容：尝试 JSON 解析判定类型
    if (typeof content === 'string') {
      try {
        JSON.parse(content);
        return { type: 'structured', content, isError: false };
      } catch {
        return { type: 'text', content, isError: false };
      }
    }

    // info null 或 undefined 返回空文本
    if (content == null) {
      return { type: 'text', content: '', isError: false };
    }

    // info 数组内容：提取文本块或转为结构化
    if (Array.isArray(content)) {
      // info 空数组返回空文本
      if (content.length === 0) {
        return { type: 'text', content: '', isError: false };
      }

      const textBlocks = content
        .filter((b): b is { type: 'text'; text: string } =>
          isRecordValue(b) && b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text);

      // info 全部为文本块时合并并尝试解析
      if (textBlocks.length === content.length) {
        const combined = textBlocks.join('\n');
        try {
          JSON.parse(combined);
          return { type: 'structured', content: combined, isError: false };
        } catch {
          return { type: 'text', content: combined, isError: false };
        }
      }

      // info 含非文本块时转为结构化 JSON 字符串
      return { type: 'structured', content: stringifyJsonValue(content), isError: false };
    }

    // info 对象内容：检测错误类型或转为结构化
    if (isRecordValue(content)) {
      // info type 以 _error 结尾判定为错误
      if (typeof content.type === 'string' && content.type.endsWith('_error')) {
        return { type: 'error', content: stringifyJsonValue(content), isError: true };
      }
      return { type: 'structured', content: stringifyJsonValue(content), isError: false };
    }

    // info 其他类型转为字符串
    return { type: 'text', content: String(content ?? ''), isError: false };

  }

  // info 判断工具结果是否为错误
  // info 检查 is_error 标志或内容块的 type 是否以 _error 结尾
  private isToolResultError(result: { is_error?: boolean; content?: unknown }): boolean {
    // info 显式错误标志
    if (result.is_error === true) return true;
    // info 内容为对象且 type 以 _error 结尾
    const content = result.content;
    if (isRecordValue(content) && !Array.isArray(content) && typeof content.type === 'string') {
      return content.type.endsWith('_error');
    }
    return false;

  }

  // info 解析 MCP 工具结果的工具调用 ID
  // info 优先使用 tool_use_id，否则按工具名查找未完成的工具状态
  private resolveMcpToolCallId(mcpResult: McpToolResultContent): string | undefined {
    if (mcpResult.tool_use_id) {
      return mcpResult.tool_use_id;
    }
    // info 按工具名查找最近一个未完成的工具状态
    const toolName = mcpResult.tool_name ?? '';
    if (toolName) {
      const states = this.getToolStatesByName(toolName);
      const pending = states.find((s) => s.status === 'pending' || s.status === 'running');
      if (pending) {
        return pending.toolCallId;
      }
    }
    return undefined;

  }

  // info 规范化 MCP 工具结果内容
  // info 含非文本内容时规范化为结构化 JSON 字符串，否则按通用逻辑规范化
  private normalizeMcpToolResult(mcpResult: McpToolResultContent): NormalizedToolResult {
    const content = mcpResult.content;

    // info 字符串内容直接按通用逻辑规范化
    if (typeof content === 'string') {
      return this.normalizeToolResult(content);
    }

    // info 含非文本内容（图片/audio/resource）时转为结构化 JSON 字符串
    if (hasMcpNonTextContent(content)) {
      const structured = {
        content: normalizeMcpToolContent(content),
        metadata: {
          type: 'mcp',
          serverName: mcpResult.server_name ?? 'MCP',
          serverId: mcpResult.server_name ?? 'unknown',
        },
      };
      return {
        type: 'structured',
        content: stringifyJsonValue(structured),
        isError: false,
      };
    }

    // info 纯文本内容按通用逻辑规范化
    return this.normalizeToolResult(content);

  }

  // info 规范化网页搜索结果
  // info 优先使用 SDK 标准 content 字段，回退到旧格式 results 数组
  private normalizeWebSearchResult(webResult: WebSearchToolResultContent): NormalizedToolResult {
    // info SDK 标准 content 字段
    if (webResult.content !== undefined) {
      return this.normalizeToolResult(webResult.content);
    }

    // info 旧格式 results 数组转为结构化 JSON 字符串
    if (webResult.results && webResult.results.length > 0) {
      const formatted = {
        query: webResult.query ?? '',
        results: webResult.results.map((r) => ({
          title: r.title,
          url: r.url,
          snippet: r.snippet,
        })),
        totalResults: webResult.total_results ?? webResult.results.length,
      };
      return {
        type: 'structured',
        content: stringifyJsonValue(formatted),
        isError: false,
      };
    }

    // info 空结果返回空文本
    return { type: 'text', content: '', isError: false };

  }

  // info 构建工具提供者元数据
  // info 包含父工具调用 ID、SDK 块类型、服务器名称、工具类型等信息
  private buildToolProviderMetadata(
    state: ToolState | undefined,
    extra: Record<string, unknown>,
  ): Record<string, Record<string, unknown>> {
    const claudeCode: Record<string, unknown> = {};
    // info 从工具状态提取元数据
    if (state) {
      if (state.parentToolCallId) {
        claudeCode.parentToolCallId = state.parentToolCallId;
      }
      if (state.serverName) {
        claudeCode.serverName = state.serverName;
      }
      if (state.sdkBlockType) {
        claudeCode.sdkBlockType = state.sdkBlockType;
      }
      if (state.toolType) {
        claudeCode.toolType = state.toolType;
      }
    }
    // info 合并额外元数据
    for (const [key, value] of Object.entries(extra)) {
      if (value !== undefined) {
        claudeCode[key] = value;
      }
    }

    return {
      'claude-code': claudeCode,
    };

  }

  // info 获取回退父工具调用 ID
  // info 当存在唯一活跃子代理工具时，将其作为后续子工具的父调用 ID
  private getFallbackParentId(): string | undefined {
    if (this.activeTaskTools.size === 1) {
      return this.activeTaskTools.keys().next().value;
    }
    return undefined;
  }

  // info 报告 MCP 服务器连接问题
  // info 检测状态为 failed 或需要认证的服务器并输出警告日志
  private logMcpConnectionIssues(
    mcpServers: Array<{ name?: string; status?: string; error?: string }> | undefined,
  ): void {
    if (!Array.isArray(mcpServers) || mcpServers.length === 0) {
      return;
    }

    // info 筛选需要关注的服务器（连接失败或需要认证）
    const needsAttention = mcpServers.filter((s) => {
      const status = typeof s.status === 'string' ? s.status.toLowerCase() : '';
      return status === 'failed' || status === 'needs-auth' || status === 'needs_auth';
    });
    if (needsAttention.length === 0) {
      return;
    }

    // info 拼接服务器详情
    const details = needsAttention
      .map((s) => {
        const name = typeof s.name === 'string' && s.name.trim() ? s.name : '<unknown>';
        const status = typeof s.status === 'string' && s.status.trim() ? s.status : 'unknown';
        const error = typeof s.error === 'string' && s.error.trim() ? ` (${s.error})` : '';
        return `${name}:${status}${error}`;
      })
      .join(', ');

    logger.warn('[ClaudeCodeStreamAdapter] MCP 服务器未连接', {
      sessionId: this.sid,
      details,
    });

  }

  // info 规范化 MCP 工具名称
  // info 将 mcp__server__tool 格式解析为 { serverName, toolName }
  normalizeMcpToolName(fullToolName: string): { serverName: string; toolName: string } {
    if (fullToolName.startsWith('mcp__')) {
      const parts = fullToolName.split('__');
      if (parts.length >= 3) {
        return {
          serverName: parts[1],
          toolName: parts.slice(2).join('__'),
        };
      }
    }
    return { serverName: '', toolName: fullToolName };
  }

  // info 获取 MCP 工具友好名称
  // info 优先使用 mcpToolMetadata 中注册的友好名称，回退到 normalizeMcpToolName 结果
  getMcpToolFriendlyName(fullToolName: string): string {
    const metadata = this.mcpToolMetadata.get(fullToolName);
    if (metadata) return metadata.name;
    // info 回退到 normalizeMcpToolName
    const { serverName, toolName } = this.normalizeMcpToolName(fullToolName);
    return serverName ? `${serverName}:${toolName}` : toolName;
  }

  // info 更新 chunk 回调（用于驱动复用场景）
  updateChunkCallback(callback: ChunkCallback): void {
    this.chunkCallback = callback;
  }
}

// info 将 SDK 消息流转换为 UIMessageChunk 迭代器
// info 作为 AsyncGenerator，方便与 SDK 的 query() AsyncGenerator 集成
export async function* convertSdkStreamToChunks(
  sdkStream: AsyncGenerator<SDKMessage, void, undefined>,
  adapter: ClaudeCodeStreamAdapter,
): AsyncGenerator<UIMessageChunk, void, undefined> {
  try {
    for await (const message of sdkStream) {
      const chunks: UIMessageChunk[] = [];
      adapter.processMessage(message, (chunk) => {
        chunks.push(chunk);
      });
      for (const chunk of chunks) {
        yield chunk;
      }
    }
  } finally {
    adapter.reset();
  }
}
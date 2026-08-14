/**
 * Proxy Stream Service
 *
 * 将 API Gateway 请求通过 SystemAiAgent.streamChat() 路由到 AI 运行时。
 * 适配：移除 AiStreamManager.streamPrompt() 和 SseListener，
 * 改为调用 SystemAiAgent.streamChat()。
 */

import { aiLogger } from '../../logger';
import { resolveRuntimeConfigForAccount } from '../core/resolveAIAssistantRuntimeConfig';
import { SystemAiAgent } from '../agents/SystemAiAgent';
import type { AnyAgentTool } from '../../ai/tools/_shared/toolTypes';
import type { ModelMessage, UIMessage, UIMessageChunk } from 'ai';
import { v4 as uuidv4 } from 'uuid';

import type {
  InputFormat,
  InputParamsMap,
  ISseFormatter,
  IStreamAdapter,
  OutputFormat,
} from './adapters';
import { MessageConverterFactory, StreamAdapterFactory } from './adapters';
import { buildStreamErrorFrame } from './errors';
import { resolveGatewayModelAddress } from './utils/models';

const logger = aiLogger;

type StartupState = 'pending' | 'committed' | 'abandoned' | 'failed';

const STARTUP_COMMIT_CHUNK_TYPES: ReadonlySet<string> = new Set([
  'text-start',
  'text-delta',
  'text-end',
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  'tool-input-available',
  'finish',
]);

function isStartupCommitChunk(chunk: { type: string }): boolean {
  return STARTUP_COMMIT_CHUNK_TYPES.has(chunk.type);
}

/** 所有支持的输入参数联合类型。 */
type InputParams = InputParamsMap[InputFormat];

/**
 * 消息请求配置。
 */
export interface MessageConfig {
  modelId?: string;
  params: unknown;
  modelString?: string;
  streaming?: boolean;
  inputFormat?: InputFormat;
  outputFormat?: OutputFormat;
  signal?: AbortSignal;
  onError?: (error: unknown) => void;
  onComplete?: () => void;
  // info HTTP 请求头（用于从自定义 header 提取 providerKey 等信息）
  headers?: Record<string, string | string[] | undefined>;
}

/**
 * 处理网关消息请求。
 * 返回 Web Response（SSE 流或 JSON）。
 */
export async function processMessage(config: MessageConfig): Promise<Response> {
  const {
    inputFormat = 'anthropic',
    outputFormat = 'anthropic',
    onError,
    onComplete,
    signal,
  } = config;
  const params = config.params as InputParams;

  const asClientError = (error: unknown): Error & { status: number } => {
    const err = (
      error instanceof Error ? error : new Error(String(error))
    ) as Error & { status: number };
    err.status = 400;
    return err;
  };

  // 1. 解析模型地址
  const modelString =
    config.modelString ??
    ('model' in params ? (params as { model?: string }).model : undefined);
  if (!modelString || typeof modelString !== 'string') {
    throw asClientError(new Error('Request is missing a "model" field'));
  }

  // info 优先从自定义 header 读取 providerKey（SDK 通过 ANTHROPIC_CUSTOM_HEADERS 注入）
  // info fallback 到 body.model 解析（兼容旧格式 providerId:modelId）
  const headerProviderKey =
    (config.headers?.['x-yuna-provider-key'] as string | undefined) ??
    (config.headers?.['X-Yuna-Provider-Key'] as string | undefined) ??
    (config.headers?.['x-yuan-provider-key'] as string | undefined) ??
    (config.headers?.['X-Yuan-Provider-Key'] as string | undefined);

  let resolvedAddress: ReturnType<typeof resolveGatewayModelAddress>;
  try {
    if (headerProviderKey) {
      // info header 模式：providerKey 来自 header，modelId 来自 body.model（纯模型名）
      resolvedAddress = {
        providerId: headerProviderKey,
        apiModelId: modelString,
        uniqueModelId: `${headerProviderKey}/${modelString}`,
        provider: { id: headerProviderKey },
      };
    } else {
      // info 兼容模式：从 body.model 解析 providerId:modelId
      resolvedAddress = resolveGatewayModelAddress(modelString);
    }
  } catch (error) {
    throw asClientError(error);
  }

  const { providerId, apiModelId: modelId } = resolvedAddress;

  const isStreaming =
    config.streaming ??
    ('stream' in params && (params as { stream?: boolean }).stream === true);

  // info 根据 providerKey 解析真实 provider 配置（apiKey、baseUrl 等）
  // info resolveRuntimeConfigForAccount 期望格式为 "providerKey/modelId"（如 custom-custom8a/glm-5.2）
  // info 避免使用全局默认 runtime，确保使用正确的凭据调用上游 API
  const accountRef = `${providerId}/${modelId}`;
  const providerRuntimeConfig =
    await resolveRuntimeConfigForAccount(accountRef);
  if (!providerRuntimeConfig) {
    throw asClientError(
      new Error(
        `Provider "${providerId}" (model="${modelId}") 未找到或未配置有效的 API Key`,
      ),
    );
  }

  logger.info(
    `[GatewayProxy] 开始处理 ${isStreaming ? '流式' : '非流式'} 请求: providerId=${providerId}, modelId=${modelId}`,
  );

  // 2. 构建消息转换器和适配器
  const converter = MessageConverterFactory.create(inputFormat, {});
  const messages = converter.toUIMessages(params);

  // 3. 提取系统提示词和用户消息
  // 将 messages 转换为 SystemAiAgent.streamChat 所需的格式
  const systemMsg = messages.find((m) => m.role === 'system');
  const systemPrompt = systemMsg ? extractTextFromParts(systemMsg) : '';
  const nonSystemMessages = messages.filter((m) => m.role !== 'system');

  // 构建用户消息和上下文消息
  const lastUserMsg = nonSystemMessages.filter((m) => m.role === 'user').pop();
  const userMessage = lastUserMsg
    ? extractTextFromParts(lastUserMsg)
    : 'Continue';
  const contextMessages = nonSystemMessages.filter(
    (m) => m.role !== 'user',
  ) as UIMessage[];

  // 4. 调用 SystemAiAgent
  const agent = SystemAiAgent.getInstance();

  // 构建工具适配器（网关场景不传入客户端工具，留空即可）
  const rawTools: AnyAgentTool[] = [];
  const toolSet = agent.createToolAdapter(rawTools, {
    ...providerRuntimeConfig,
    providerKey: providerId,
    modelId,
    accountId: providerRuntimeConfig.accountId,
    modelRef: `${providerId}/${modelId}`,
    baseUrl: providerRuntimeConfig.baseUrl,
    apiKey: providerRuntimeConfig.apiKey,
    apiProtocol: providerRuntimeConfig.apiProtocol,
    vendorId: providerRuntimeConfig.vendorId,
  });

  // 5. 适配器和格式化器
  const adapter: IStreamAdapter = StreamAdapterFactory.createAdapter(
    outputFormat,
    {
      model: `${providerId}:${modelId}`,
    },
  );
  const formatter: ISseFormatter =
    StreamAdapterFactory.getFormatter(outputFormat);

  // 设置输入 token 数（简化处理）
  adapter.setInputTokens(0);

  if (isStreaming) {
    // 流式响应
    const encoder = new TextEncoder();
    let startupState: StartupState = 'pending';
    let resolveStartup!: () => void;
    let rejectStartup!: (error: unknown) => void;
    const startup = new Promise<void>((resolve, reject) => {
      resolveStartup = resolve;
      rejectStartup = reject;
    });
    const bufferedFrames: Uint8Array[] = [];
    // 创建独立的 AbortController 用于流取消
    const abortController = new AbortController();
    const streamSignal = abortController.signal;

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;

        const commit = () => {
          if (startupState !== 'pending') return;
          startupState = 'committed';
          for (const frame of bufferedFrames) controller.enqueue(frame);
          bufferedFrames.length = 0;
          resolveStartup();
        };
        const fail = (error: unknown) => {
          if (startupState !== 'pending') return;
          startupState = 'failed';
          bufferedFrames.length = 0;
          rejectStartup(error);
        };
        const abandon = () => {
          if (startupState !== 'pending') return;
          startupState = 'abandoned';
          bufferedFrames.length = 0;
          resolveStartup();
        };
        const safeClose = () => {
          if (closed) return;
          closed = true;
          signal?.removeEventListener('abort', onAbort);
          try {
            controller.close();
          } catch {
            // already closed
          }
        };
        const complete = () => {
          commit();
          safeClose();
          logger.info(
            `[GatewayProxy] 消息完成: providerId=${providerId}, modelId=${modelId}`,
          );
          onComplete?.();
        };
        const write = (data: string) => {
          if (closed) return;
          const frame = encoder.encode(data);
          if (startupState === 'pending') bufferedFrames.push(frame);
          else if (startupState === 'committed') controller.enqueue(frame);
        };

        const onAbort = () => {
          abandon();
          safeClose();
        };

        if (signal) {
          if (signal.aborted) onAbort();
          else signal.addEventListener('abort', onAbort, { once: true });
        }

        try {
          // 调用 SystemAiAgent.streamChat，使用组合信号（HTTP 请求信号 + 流取消信号）
          const combinedSignal =
            signal && streamSignal
              ? AbortSignal.any([signal, streamSignal])
              : (signal ?? streamSignal);
          const { streamResult } = await agent.streamChat(
            systemPrompt,
            userMessage,
            toolSet,
            combinedSignal,
            contextMessages as unknown as ModelMessage[],
            {
              ...providerRuntimeConfig,
              providerKey: providerId,
              modelId,
              accountId: providerRuntimeConfig.accountId,
              modelRef: `${providerId}/${modelId}`,
              baseUrl: providerRuntimeConfig.baseUrl,
              apiKey: providerRuntimeConfig.apiKey,
              apiProtocol: providerRuntimeConfig.apiProtocol,
              vendorId: providerRuntimeConfig.vendorId,
            },
            rawTools,
          );

          // 从 fullStream 读取并转换为 UIMessageChunk 格式
          let textId = `text-${uuidv4().slice(0, 8)}`;
          let hasTextContent = false;

          for await (const part of streamResult.fullStream) {
            if (part.type === 'text-delta') {
              // info text-delta 紧跟 text-start 后到达，直接发送 delta（start 已在 text-start 分支发送）
              // info 兼容 AI SDK 不发 text-start 直接发 text-delta 的场景
              if (!hasTextContent) {
                hasTextContent = true;
                // text-start
                const startChunk = { type: 'text-start' as const, id: textId };
                if (isStartupCommitChunk(startChunk)) commit();
                const events = adapter.transformChunk(
                  startChunk as UIMessageChunk,
                );
                for (const event of events) {
                  write(formatter.formatEvent(event));
                }
              }
              const deltaChunk = {
                type: 'text-delta' as const,
                id: textId,
                delta: part.text,
              };
              if (isStartupCommitChunk(deltaChunk)) commit();
              const events = adapter.transformChunk(
                deltaChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'text-start') {
              // info text-start 到达时直接发送 start chunk，避免 text-delta 重复补发
              textId = part.id;
              hasTextContent = true;
              const startChunk = { type: 'text-start' as const, id: textId };
              if (isStartupCommitChunk(startChunk)) commit();
              const startEvents = adapter.transformChunk(
                startChunk as UIMessageChunk,
              );
              for (const event of startEvents) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'text-end') {
              if (hasTextContent) {
                const endChunk = { type: 'text-end' as const, id: textId };
                if (isStartupCommitChunk(endChunk)) commit();
                const events = adapter.transformChunk(
                  endChunk as UIMessageChunk,
                );
                for (const event of events) {
                  write(formatter.formatEvent(event));
                }
              }
              // 准备下一个文本块
              textId = `text-${uuidv4().slice(0, 8)}`;
              hasTextContent = false;
            } else if (part.type === 'reasoning-delta') {
              const rId = part.id || `reasoning-${uuidv4().slice(0, 8)}`;
              const reasoningChunk = {
                type: 'reasoning-delta' as const,
                id: rId,
                delta: part.text,
              };
              if (isStartupCommitChunk(reasoningChunk)) commit();
              const events = adapter.transformChunk(
                reasoningChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'reasoning-start') {
              const rId = part.id || `reasoning-${uuidv4().slice(0, 8)}`;
              const reasoningStartChunk = {
                type: 'reasoning-start' as const,
                id: rId,
              };
              if (isStartupCommitChunk(reasoningStartChunk)) commit();
              const events = adapter.transformChunk(
                reasoningStartChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'reasoning-end') {
              const rId = part.id || `reasoning-${uuidv4().slice(0, 8)}`;
              const reasoningEndChunk = {
                type: 'reasoning-end' as const,
                id: rId,
              };
              if (isStartupCommitChunk(reasoningEndChunk)) commit();
              const events = adapter.transformChunk(
                reasoningEndChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'tool-call') {
              const toolCallChunk = {
                type: 'tool-input-available' as const,
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                input: part.input,
              };
              if (isStartupCommitChunk(toolCallChunk)) commit();
              const events = adapter.transformChunk(
                toolCallChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'finish') {
              const finishChunk = {
                type: 'finish' as const,
                finishReason: part.finishReason,
              };
              if (isStartupCommitChunk(finishChunk)) commit();
              const events = adapter.transformChunk(
                finishChunk as UIMessageChunk,
              );
              for (const event of events) {
                write(formatter.formatEvent(event));
              }
            } else if (part.type === 'error') {
              onError?.(part.error);
              const errorFrame = buildStreamErrorFrame(
                outputFormat,
                part.error,
              );
              write(errorFrame);
            }
          }

          // 发送完成事件
          const finalEvents = adapter.finalizeEvents();
          for (const event of finalEvents) {
            write(formatter.formatEvent(event));
          }
          write(formatter.formatDone());

          complete();
        } catch (error) {
          if (startupState === 'pending') {
            fail(error);
          }
          onError?.(error);
          const errorFrame = buildStreamErrorFrame(outputFormat, error);
          write(errorFrame);
          safeClose();
        }
      },
      cancel() {
        abortController.abort();
      },
    });

    const response = new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
    await startup;
    return response;
  }

  // 非流式响应
  try {
    const { streamResult, collectResult } = await agent.streamChat(
      systemPrompt,
      userMessage,
      toolSet,
      signal,
      contextMessages as unknown as ModelMessage[],
      {
        ...providerRuntimeConfig,
        providerKey: providerId,
        modelId,
        accountId: providerRuntimeConfig.accountId,
        modelRef: `${providerId}/${modelId}`,
        baseUrl: providerRuntimeConfig.baseUrl,
        apiKey: providerRuntimeConfig.apiKey,
        apiProtocol: providerRuntimeConfig.apiProtocol,
        vendorId: providerRuntimeConfig.vendorId,
      },
      rawTools,
    );

    // 消费流：将 fullStream 事件喂给适配器
    for await (const part of streamResult.fullStream) {
      if (part.type === 'text-delta') {
        adapter.transformChunk({
          type: 'text-delta',
          id: 'text',
          delta: part.text,
        } as UIMessageChunk);
      } else if (part.type === 'tool-call') {
        adapter.transformChunk({
          type: 'tool-input-available',
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          input: part.input,
        } as UIMessageChunk);
      } else if (part.type === 'finish') {
        adapter.transformChunk({
          type: 'finish',
          finishReason: part.finishReason,
        } as UIMessageChunk);
      } else if (part.type === 'error') {
        onError?.(part.error);
        throw part.error;
      }
    }

    // 等待完整结果
    await collectResult();

    // 刷新适配器
    adapter.finalizeEvents();

    logger.info(
      `[GatewayProxy] 非流式消息完成: providerId=${providerId}, modelId=${modelId}`,
    );
    onComplete?.();

    return new Response(JSON.stringify(adapter.buildNonStreamingResponse()), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error(
      `[GatewayProxy] 消息处理错误: ${error instanceof Error ? error.message : String(error)}`,
    );
    onError?.(error);
    throw error;
  }
}

/**
 * 从 UIMessage 中提取文本内容。
 */
function extractTextFromParts(msg: UIMessage): string {
  if (!msg.parts) return '';
  return msg.parts
    .filter((p) => p.type === 'text')
    .map((p) => (p as { text: string }).text)
    .join('\n');
}

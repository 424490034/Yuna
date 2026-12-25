/**
 * IDE 云端模型对话适配：把无工具/有工具的请求转成 IDE 语言模型调用。
 */
import { generateText, streamText } from 'ai';
import type { AIAssistantRuntimeConfig } from '../aiRuntime/core/types';
import { createLanguageModel } from '../aiRuntime/core/modelFactory';
import {
  decodeIdeCloudModelKey,
  type IdeCloudModelKey,
} from '../../../shared/localLlm/cloud';
import {
  generationOptions,
  toIdeCloudModelMessages,
  withJsonSchemaInstruction,
} from './ideCloudMessageCore';

// 模型解析结果
export type IdeCloudResolveConfig =
  | { ok: true; config: AIAssistantRuntimeConfig }
  | { ok: false; error: string };

// 运行时依赖（测试可替换 AI 生成函数）
export interface IdeCloudModelRuntimeDeps {
  resolveConfig: (ref: IdeCloudModelKey) => IdeCloudResolveConfig;
  generate?: typeof generateText;
  stream?: typeof streamText;
  createModel?: typeof createLanguageModel;
}

// OpenAI 兼容的对话结果
export interface IdeCloudChatValue {
  choices: Array<{
    message: {
      role: 'assistant';
      content: string;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    };
    finish_reason: string | null;
  }>;
}

// 对话结果
export type IdeCloudChatResult =
  | { ok: true; value: IdeCloudChatValue }
  | { ok: false; error: string };

// 读取字符串字段
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// IDE 云端模型运行时
export class IdeCloudModelRuntime {
  constructor(private readonly deps: IdeCloudModelRuntimeDeps) {}

  // 非流式对话
  async chat(body: Record<string, unknown>): Promise<IdeCloudChatResult> {
    const ref = decodeIdeCloudModelKey(textOf(body.model));
    if (!ref) return { ok: false, error: '云端模型引用无效，请重新选择 IDE 模型。' };
    const resolved = this.deps.resolveConfig(ref);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const messages = toIdeCloudModelMessages(body.messages);
    if (!messages) return { ok: false, error: '当前云端调用只支持文本消息与配对完整的工具消息。' };
    const instructed = withJsonSchemaInstruction(messages, body);
    try {
      const model = (this.deps.createModel ?? createLanguageModel)(resolved.config);
      const generate = this.deps.generate ?? generateText;
      const result = await generate(
        generationOptions(body, model, instructed) as Parameters<typeof generateText>[0],
      );
      const toolCalls = Array.isArray(result.toolCalls)
        ? result.toolCalls.map((call) => ({
            id: call.toolCallId,
            type: 'function' as const,
            function: {
              name: call.toolName,
              arguments: JSON.stringify(call.input ?? {}),
            },
          }))
        : [];
      const structured = result as unknown as { output?: unknown };
      const text =
        result.text || (structured.output !== undefined ? JSON.stringify(structured.output) : '');
      return {
        ok: true,
        value: {
          choices: [
            {
              message: {
                role: 'assistant',
                content: text,
                ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
              },
              finish_reason: result.finishReason ?? null,
            },
          ],
        },
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  // 流式对话：按 OpenAI SSE 分片回传给兼容 API 调用方
  async chatStream(
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
    signal?: AbortSignal,
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const ref = decodeIdeCloudModelKey(textOf(body.model));
    if (!ref) return { ok: false, error: '云端模型引用无效，请重新选择 IDE 模型。' };
    const resolved = this.deps.resolveConfig(ref);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    const messages = toIdeCloudModelMessages(body.messages);
    if (!messages) return { ok: false, error: '当前云端调用只支持文本消息与配对完整的工具消息。' };
    const instructed = withJsonSchemaInstruction(messages, body);
    const encoder = new TextEncoder();
    const send = (payload: unknown): void => {
      onChunk(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
    };
    try {
      const model = (this.deps.createModel ?? createLanguageModel)(resolved.config);
      const stream = this.deps.stream ?? streamText;
      const options = generationOptions(body, model, instructed);
      if (signal) options.abortSignal = signal;
      const result = await stream(options as Parameters<typeof streamText>[0]);
      const id = `chatcmpl-${Date.now()}`;
      const created = Math.floor(Date.now() / 1000);
      for await (const delta of result.textStream) {
        if (!delta) continue;
        send({
          id,
          object: 'chat.completion.chunk',
          created,
          model: textOf(body.model),
          choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
        });
      }
      send({
        id,
        object: 'chat.completion.chunk',
        created,
        model: textOf(body.model),
        choices: [{ index: 0, delta: {}, finish_reason: (await result.finishReason) ?? null }],
      });
      onChunk(encoder.encode('data: [DONE]\n\n'));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}

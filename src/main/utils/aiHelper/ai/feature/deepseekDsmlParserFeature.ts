// info DeepSeek DSML 标记解析 Feature
// info  src/main/ai/runtime/aiSdk/params/features/deepseekDsmlParserPlugin.ts
// info 将 DeepSeek 文本 delta 中的 DSML 标记提取为工具调用
// info 在 reasoningExtraction 之前运行，确保推理提取看到正确的工具调用

import type { AiPlugin } from '../../aiCore/core/plugins/types';

import type { RequestFeature } from './RequestFeature';

// info DSML 标记常量
const TOOL_CALLS_OPEN = '<' + 'tool_calls' + '>';
const TOOL_CALLS_CLOSE = '<' + '/' + 'tool_calls' + '>';

// info DSML 调用结构
interface ParsedDsmlCall {
  toolName: string;
  args: Record<string, unknown>;
}

// info 缓冲区限制
const SWALLOW_BUFFER_LIMIT = 64 * 1024;

// info 生成工具调用 ID
function generateToolCallId(): string {
  return `dsml_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

// info 解析 DSML invoke 块
function parseInvokeBlocks(dsmlContent: string): ParsedDsmlCall[] {
  const calls: ParsedDsmlCall[] = [];
  const invokeRe = /<invoke\s+name="([^"]+)">([\s\S]*?)<\/invoke>/g;
  const paramRe =
    /<parameter\s+name="([^"]+)"(?:\s+string="(true|false)")?>([\s\S]*?)<\/parameter>/g;

  let invokeMatch: RegExpExecArray | null;
  while ((invokeMatch = invokeRe.exec(dsmlContent)) !== null) {
    const toolName = invokeMatch[1];
    const inner = invokeMatch[2];
    const args: Record<string, unknown> = {};

    let paramMatch: RegExpExecArray | null;
    while ((paramMatch = paramRe.exec(inner)) !== null) {
      const paramName = paramMatch[1];
      const isString = paramMatch[2] !== 'false';
      const rawValue = paramMatch[3];
      if (isString) {
        args[paramName] = rawValue;
      } else {
        try {
          args[paramName] = JSON.parse(rawValue);
        } catch {
          args[paramName] = rawValue;
        }
      }
    }
    calls.push({ toolName, args });
  }
  return calls;
}

// info 查找 buffer 末尾是否为目标的部分前缀
function findPartialPrefix(buffer: string, target: string): number {
  const maxLen = Math.min(buffer.length, target.length - 1);
  for (let len = maxLen; len > 0; len--) {
    if (target.startsWith(buffer.slice(buffer.length - len))) {
      return buffer.length - len;
    }
  }
  return -1;
}

// info 创建 DeepSeek DSML 解析器中间件
function createDeepseekDsmlParserMiddleware(): Record<string, unknown> {
  return {
    specificationVersion: 'v3',

    // info 流式包装：检测 DSML 标记并转换为 tool-call 事件
    wrapStream: async ({
      doStream,
    }: {
      doStream: () => Promise<Record<string, unknown>>;
    }) => {
      const { stream, ...rest } = await doStream();
      if (!stream) return { stream, ...rest };

      let textBuffer = '';
      let dsmlBuffer = '';
      let inDsml = false;
      let activeTextId: string | null = null;
      let extractedToolCalls = false;

      const drainDsmlBuffer = (
        controller: TransformStreamDefaultController<Record<string, unknown>>,
        textId: string,
      ): void => {
        const closeIdx = dsmlBuffer.indexOf(TOOL_CALLS_CLOSE);
        if (closeIdx === -1) {
          if (dsmlBuffer.length > SWALLOW_BUFFER_LIMIT) {
            console.warn(
              '[deepseekDsmlParser] DSML buffer 超过限制，回退为文本',
            );
            controller.enqueue({
              type: 'text-delta',
              id: textId,
              delta: TOOL_CALLS_OPEN + dsmlBuffer,
            });
            dsmlBuffer = '';
            inDsml = false;
          }
          return;
        }

        const blockContent = dsmlBuffer.slice(0, closeIdx);
        const remainder = dsmlBuffer.slice(closeIdx + TOOL_CALLS_CLOSE.length);
        const calls = parseInvokeBlocks(blockContent);

        if (calls.length === 0) {
          controller.enqueue({
            type: 'text-delta',
            id: textId,
            delta: TOOL_CALLS_OPEN + blockContent + TOOL_CALLS_CLOSE,
          });
        } else {
          for (const call of calls) {
            const id = generateToolCallId();
            const inputJson = JSON.stringify(call.args);
            controller.enqueue({
              type: 'tool-input-start',
              id,
              toolName: call.toolName,
            });
            controller.enqueue({
              type: 'tool-input-delta',
              id,
              delta: inputJson,
            });
            controller.enqueue({ type: 'tool-input-end', id });
            controller.enqueue({
              type: 'tool-call',
              toolCallId: id,
              toolName: call.toolName,
              input: inputJson,
            });
          }
          extractedToolCalls = true;
        }

        dsmlBuffer = '';
        inDsml = false;
        textBuffer = remainder;
        if (textBuffer) enqueueRemainderText(controller, textId);
      };

      const enqueueRemainderText = (
        controller: TransformStreamDefaultController<Record<string, unknown>>,
        textId: string,
      ): void => {
        const startIdx = textBuffer.indexOf(TOOL_CALLS_OPEN);
        if (startIdx === -1) {
          const partialIdx = findPartialPrefix(textBuffer, TOOL_CALLS_OPEN);
          if (partialIdx >= 0) {
            const safe = textBuffer.slice(0, partialIdx);
            if (safe)
              controller.enqueue({
                type: 'text-delta',
                id: textId,
                delta: safe,
              });
            textBuffer = textBuffer.slice(partialIdx);
          } else {
            if (textBuffer)
              controller.enqueue({
                type: 'text-delta',
                id: textId,
                delta: textBuffer,
              });
            textBuffer = '';
          }
          return;
        }
        if (startIdx > 0) {
          controller.enqueue({
            type: 'text-delta',
            id: textId,
            delta: textBuffer.slice(0, startIdx),
          });
        }
        dsmlBuffer = textBuffer.slice(startIdx + TOOL_CALLS_OPEN.length);
        textBuffer = '';
        inDsml = true;
        drainDsmlBuffer(controller, textId);
      };

      const filtered = (stream as ReadableStream).pipeThrough(
        new TransformStream<Record<string, unknown>, Record<string, unknown>>({
          transform(
            chunk: Record<string, unknown>,
            controller: TransformStreamDefaultController<
              Record<string, unknown>
            >,
          ) {
            if (chunk.type === 'text-start') {
              activeTextId = chunk.id as string;
              controller.enqueue(chunk);
              return;
            }

            if (chunk.type === 'text-end') {
              const textId =
                (chunk.id as string) || activeTextId || 'dsml-fallback';
              if (inDsml) {
                controller.enqueue({
                  type: 'text-delta',
                  id: textId,
                  delta: TOOL_CALLS_OPEN + dsmlBuffer,
                });
                dsmlBuffer = '';
                inDsml = false;
              } else if (textBuffer) {
                controller.enqueue({
                  type: 'text-delta',
                  id: textId,
                  delta: textBuffer,
                });
                textBuffer = '';
              }
              controller.enqueue(chunk);
              activeTextId = null;
              return;
            }

            if (chunk.type === 'finish') {
              if (
                extractedToolCalls &&
                chunk.finishReason &&
                (chunk.finishReason as Record<string, unknown>).unified ===
                  'stop'
              ) {
                controller.enqueue({
                  ...chunk,
                  finishReason: {
                    ...((chunk.finishReason as Record<string, unknown>) || {}),
                    unified: 'tool-calls',
                  },
                });
              } else {
                controller.enqueue(chunk);
              }
              return;
            }

            if (chunk.type !== 'text-delta') {
              controller.enqueue(chunk);
              return;
            }

            const textId =
              (chunk.id as string) || activeTextId || 'dsml-fallback';
            if (!activeTextId) activeTextId = textId;

            if (inDsml) {
              dsmlBuffer += chunk.delta as string;
              drainDsmlBuffer(controller, textId);
              return;
            }

            textBuffer += chunk.delta as string;
            enqueueRemainderText(controller, textId);
          },

          flush(
            controller: TransformStreamDefaultController<
              Record<string, unknown>
            >,
          ) {
            const textId = activeTextId ?? 'dsml-fallback';
            if (inDsml) {
              controller.enqueue({
                type: 'text-delta',
                id: textId,
                delta: TOOL_CALLS_OPEN + dsmlBuffer,
              });
            } else if (textBuffer) {
              controller.enqueue({
                type: 'text-delta',
                id: textId,
                delta: textBuffer,
              });
            }
            textBuffer = '';
            dsmlBuffer = '';
            inDsml = false;
          },
        }),
      );

      return { stream: filtered, ...rest };
    },

    // info 非流式包装：从完整文本中提取 DSML 工具调用
    wrapGenerate: async ({
      doGenerate,
    }: {
      doGenerate: () => Promise<Record<string, unknown>>;
    }) => {
      const result = await doGenerate();
      const content = result.content as
        Array<Record<string, unknown>> | undefined;
      if (!Array.isArray(content)) return result;

      const newContent: Array<Record<string, unknown>> = [];
      let extracted = false;

      for (const part of content) {
        if (part.type !== 'text') {
          newContent.push(part);
          continue;
        }
        const text = part.text as string;
        const partsForText: Array<Record<string, unknown>> = [];
        let textAccum = '';
        let cursor = 0;
        let foundCallInPart = false;

        while (cursor < text.length) {
          const startIdx = text.indexOf(TOOL_CALLS_OPEN, cursor);
          if (startIdx === -1) {
            textAccum += text.slice(cursor);
            break;
          }
          const closeIdx = text.indexOf(
            TOOL_CALLS_CLOSE,
            startIdx + TOOL_CALLS_OPEN.length,
          );
          if (closeIdx === -1) {
            textAccum += text.slice(cursor);
            break;
          }

          const blockEnd = closeIdx + TOOL_CALLS_CLOSE.length;
          const blockContent = text.slice(
            startIdx + TOOL_CALLS_OPEN.length,
            closeIdx,
          );
          const calls = parseInvokeBlocks(blockContent);

          if (calls.length === 0) {
            textAccum += text.slice(cursor, blockEnd);
            cursor = blockEnd;
            continue;
          }

          textAccum += text.slice(cursor, startIdx);
          if (textAccum) {
            partsForText.push({ ...part, text: textAccum });
            textAccum = '';
          }
          for (const call of calls) {
            partsForText.push({
              type: 'tool-call',
              toolCallId: generateToolCallId(),
              toolName: call.toolName,
              input: JSON.stringify(call.args),
            });
          }
          foundCallInPart = true;
          cursor = blockEnd;
        }

        if (!foundCallInPart) {
          newContent.push(part);
          continue;
        }

        newContent.push(...partsForText);
        if (textAccum) newContent.push({ ...part, text: textAccum });
        extracted = true;
      }

      if (!extracted) return result;

      return {
        ...result,
        content: newContent,
        finishReason:
          (result.finishReason as Record<string, unknown>)?.unified === 'stop'
            ? {
                ...((result.finishReason as Record<string, unknown>) || {}),
                unified: 'tool-calls',
              }
            : result.finishReason,
      };
    },
  };
}

// info 创建 DeepSeek DSML 解析器插件
function createDeepseekDsmlParserPlugin(): AiPlugin {
  return {
    name: 'deepseekDsmlParser',
    enforce: 'pre',

    // info 配置上下文：注入 DSML 解析中间件
    configureContext: (context) => {
      const ctx = context as Record<string, unknown>;
      const middlewares = (ctx.middlewares as unknown[]) || [];
      middlewares.push(createDeepseekDsmlParserMiddleware());
      ctx.middlewares = middlewares;
    },
  };
}

// info DeepSeek DSML 解析 Feature — 仅在 DeepSeek 模型时激活
export const deepseekDsmlParserFeature: RequestFeature = {
  name: 'deepseek-dsml-parser',
  applies: (scope) => {
    const modelId = ((scope.model?.id as string) ?? '').toLowerCase();
    return modelId.includes('deepseek');
  },
  contributeModelAdapters: () => [createDeepseekDsmlParserPlugin()],
};

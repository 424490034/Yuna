// info createAiRepair — AI 驱动的工具调用参数修复
// info 当 AI SDK 抛出 InvalidToolInputError（参数 schema 校验失败）时，
// info 用同模型 generateText + Output.object 强制模型产出符合 schema 的 JSON
// info 单次修复不重试，失败返回 null 走原生错误流
// info 对齐 cherry-studio repair.ts

import {
  generateText,
  InvalidToolInputError,
  jsonSchema,
  Output,
  type JSONSchema7,
  type LanguageModel,
  type ToolCallRepairFunction,
  type ToolSet,
} from 'ai';

import { aiLogger } from '../../../logger';

// info AI 修复上下文 — 携带同请求的模型实例
export interface AiRepairContext {
  // info 与主请求相同的 LanguageModel 实例
  model: LanguageModel;
  // info 可选中止信号（主请求取消时中止修复）
  abortSignal?: AbortSignal;
}

// info 创建 experimental_repairToolCall 修复函数
// info 仅在 InvalidToolInputError 时介入；其他错误原样上抛不抢路
// info 修复手法：调 generateText + Output.object({ schema }) 强制结构化输出
// info 降级路径：schema 取数失败 / generateText 抛错 / 返回空结构 → 全部 return null
export function createAiRepair(ctx: AiRepairContext): ToolCallRepairFunction<ToolSet> {
  return async ({ toolCall, error, inputSchema }) => {
    // info 仅在参数 schema 校验失败时介入
    if (!InvalidToolInputError.isInstance(error)) return null;

    // info 取目标工具的 input schema（AI SDK 异步取数器，schema 可能是 Zod 或 jsonSchema 包装）
    let schemaJson: JSONSchema7;
    try {
      schemaJson = (await inputSchema({ toolName: toolCall.toolName })) as JSONSchema7;
    } catch {
      return null;
    }

    const inputStr =
      typeof toolCall.input === 'string'
        ? toolCall.input
        : JSON.stringify(toolCall.input);

    // info 构造修复提示 — 告知模型原始参数和校验错误，要求产出符合 schema 的 JSON
    const prompt = [
      `The previous tool call had invalid arguments. Produce a corrected JSON object that matches the schema, preserving the original intent.`,
      ``,
      `Tool: ${toolCall.toolName}`,
      `Original arguments: ${inputStr}`,
      `Validation error: ${error.message}`,
    ].join('\n');

    let repaired: unknown;
    try {
      const result = await generateText({
        model: ctx.model,
        prompt,
        output: Output.object({ schema: jsonSchema(schemaJson) }),
        ...(ctx.abortSignal ? { abortSignal: ctx.abortSignal } : {}),
      });
      repaired = result.output;
    } catch (err) {
      aiLogger.warn(
        `[createAiRepair] AI 修复 generateText 失败: ${
          err instanceof Error ? err.message : String(err)
        }`,
        {
          toolName: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
        },
      );
      return null;
    }

    // info 空结构化输出 → 放弃修复
    if (repaired === undefined || repaired === null) {
      aiLogger.warn('[createAiRepair] AI 修复返回空结构化输出', {
        toolName: toolCall.toolName,
        toolCallId: toolCall.toolCallId,
      });
      return null;
    }

    aiLogger.info('[createAiRepair] AI 修复成功', {
      toolName: toolCall.toolName,
      toolCallId: toolCall.toolCallId,
    });

    // info 序列化回 input 字符串，保留原 toolCallId / toolName
    return { ...toolCall, input: JSON.stringify(repaired) };
  };
}

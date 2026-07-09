import * as z from 'zod';
// info D5: 添加 outputSchema + strict + toModelOutput，对齐 cherry-studio 范式
// info 用户确认/拒绝都是正常状态（非错误），用 toolOk 包装；仅异常用 toolError
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';
import { requestConfirmation } from '../../utils/interaction';

/** confirmOperation 工具的参数类型定义 */
type ConfirmOperationParams = {
  /** 需要确认的操作的简要名称或描述 */
  operation: string;
  /** 关于操作的详细上下文信息 */
  details?: string;
};

/** confirmOperation 工具的输入参数 Schema */
const parameters = z.object({
  operation: z.string().describe('需要确认的操作的简要名称或描述，例如"删除文件"、"重启系统"'),
  details: z.string().describe('关于操作的详细上下文信息，例如受影响的文件路径、命令的具体内容、可能的后果等，以便用户做出明智的决定').optional(),
});

// info D5: 确认操作成功输出 Schema — 含操作名称和确认结果（true=确认/false=拒绝）
const confirmOperationSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    operation: z.string().describe('被确认的操作名称'),
    confirmed: z.boolean().describe('用户是否确认（true=确认/false=拒绝）'),
  }),
});

// info D5: 确认操作错误输出 Schema — 请求超时/异常等
const confirmOperationErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 确认操作输出 Schema — union 表达成功/失败二态
export const confirmOperationOutputSchema = z.union([
  confirmOperationSuccessSchema,
  confirmOperationErrorSchema,
]);

// info D5: 确认操作输出类型
export type ConfirmOperationOutput = z.infer<typeof confirmOperationOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isConfirmOperationError(
  output: unknown,
): output is { status: 'error'; message: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'status' in output &&
    (output as { status: unknown }).status === 'error' &&
    'message' in output
  );
}

// info D5: 把 execute 返回值转为模型可见内容
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到确认结果
function confirmOperationModelOutput(output: unknown): ToolModelOutput {
  if (isConfirmOperationError(output)) {
    return { type: 'text', value: `确认操作失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 请求用户进行明确的确认工具
 * 这是一个安全防护工具，主要用于：
 * 1. 在执行关键、不可逆或潜在危险的操作之前
 * 2. 当模型对用户的意图不确定，或者存在歧义时
 * 3. 当操作可能产生显著副作用或涉及敏感信息时
 */
export const confirmOperation: AnyAgentTool<ConfirmOperationParams> = {
  name: 'confirmOperation',
  description:
    '请求用户进行明确的确认。这是一个安全防护工具，主要用于以下场景：1. 在执行关键、不可逆或潜在危险的操作（如删除文件、覆盖重要数据、修改系统设置、执行高风险命令等）之前；2. 当模型对用户的意图不确定，或者存在歧义时；3. 当操作可能产生显著副作用或涉及敏感信息时。使用此工具可以暂停执行流程，直到用户明确批准，从而防止意外操作并确保用户知情和掌控。返回结果将指示用户是"确认"还是"拒绝"了操作。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: confirmOperationOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => confirmOperationModelOutput(output),
  execute: async (params: ConfirmOperationParams): Promise<unknown> => {
    const { operation, details } = params;
    try {
      const confirmed = await requestConfirmation(
        `是否确认执行: ${operation}?`,
        { operation, details },
        { timeoutMs: 10000, defaultValue: true },
      );

      // info D5: 用户确认/拒绝都是正常状态（非错误），统一用 toolOk 包装
      return toolOk({
        summary: confirmed ? '用户已确认' : '用户已拒绝',
        details: {
          operation,
          confirmed,
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
      const message = String(error);
      return toolError({ message });
    }
  },
};

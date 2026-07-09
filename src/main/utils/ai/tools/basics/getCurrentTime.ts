import * as z from 'zod';
import dayjs from 'dayjs';
// info D5: 添加 outputSchema + strict + toModelOutput，对齐 cherry-studio 范式
// info 时间信息不含敏感数据，toModelOutput 主要用于结构化和错误降级
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

/** getCurrentTime 工具参数类型（无参数） */
type GetCurrentTimeParams = Record<string, never>;

/** 工具参数定义（空对象） */
const parameters = z.object({});

// info D5: 时间查询成功输出 Schema — 含格式化时间、星期、时间戳
const getCurrentTimeSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    currentTime: z.string().describe('格式化后的时间 (YYYY-MM-DD HH:mm:ss)'),
    dayOfWeek: z.string().describe('星期几'),
    timestamp: z.number().describe('Unix 时间戳（毫秒）'),
  }),
});

// info D5: 时间查询错误输出 Schema
const getCurrentTimeErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 时间查询输出 Schema — union 表达成功/失败二态
export const getCurrentTimeOutputSchema = z.union([
  getCurrentTimeSuccessSchema,
  getCurrentTimeErrorSchema,
]);

// info D5: 时间查询输出类型
export type GetCurrentTimeOutput = z.infer<typeof getCurrentTimeOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isGetCurrentTimeError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化时间
function getCurrentTimeModelOutput(output: unknown): ToolModelOutput {
  if (isGetCurrentTimeError(output)) {
    return { type: 'text', value: `获取当前时间失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 获取当前系统的精确日期和时间信息工具
 * 返回格式化后的时间字符串、星期几以及 Unix 时间戳
 */
export const getCurrentTime: AnyAgentTool<GetCurrentTimeParams> = {
  name: 'getCurrentTime',
  description:
    '获取当前系统的精确日期和时间信息。返回数据结构包含：格式化后的时间字符串 (YYYY-MM-DD HH:mm:ss)、星期几 (例如 "Monday") 以及 Unix 时间戳 (毫秒)。此工具适用于多种场景：1. 为生成的文件或备份创建带有时间戳的唯一文件名；2. 在日志记录中标记事件发生的时间；3. 计算任务执行的耗时；4. 确定当前是否为工作时间；5. 回答用户关于当前时间的询问。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: getCurrentTimeOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => getCurrentTimeModelOutput(output),
  execute: async () => {
    try {
      const now = dayjs();
      // info D5: 返回 toolOk 包装（不再返回裸对象），让 outputSchema 能约束返回结构
      return toolOk({
        summary: '获取当前时间成功',
        details: {
          currentTime: now.format('YYYY-MM-DD HH:mm:ss'),
          dayOfWeek: now.format('dddd'),
          timestamp: now.valueOf(),
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

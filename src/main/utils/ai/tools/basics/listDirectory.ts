import * as z from 'zod';
import * as fs from 'fs/promises';
// info D5: 添加 outputSchema + strict + toModelOutput，对齐 cherry-studio 范式
// info 目录列表不含敏感信息，toModelOutput 主要用于结构化和错误降级
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

/** listDirectory 工具参数类型 */
type ListDirectoryParams = {
  /** 要列出内容的目录的绝对路径。如果未提供，默认使用当前工作目录 */
  path?: string;
};

/** 工具参数定义 */
const parameters = z.object({
  path: z.string().describe('要列出内容的目录的绝对路径。如果未提供，默认使用当前工作目录。').optional(),
});

// info D5: 目录列表成功输出 Schema — 含 entries 数组和 count
const listDirectorySuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    path: z.string().describe('列出的目录路径'),
    entries: z.array(z.string()).describe('目录项名称列表'),
    count: z.number().describe('目录项数量'),
  }),
});

// info D5: 目录列表错误输出 Schema — 路径不存在/权限不足
const listDirectoryErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 目录列表输出 Schema — union 表达成功/失败二态
export const listDirectoryOutputSchema = z.union([
  listDirectorySuccessSchema,
  listDirectoryErrorSchema,
]);

// info D5: 目录列表输出类型
export type ListDirectoryOutput = z.infer<typeof listDirectoryOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isListDirectoryError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化目录列表
function listDirectoryModelOutput(output: unknown): ToolModelOutput {
  if (isListDirectoryError(output)) {
    return { type: 'text', value: `列出目录失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 列出指定目录下的所有文件和子目录工具
 * 这是探索文件系统结构的基础工具
 */
export const listDirectory: AnyAgentTool<ListDirectoryParams> = {
  name: 'listDirectory',
  description:
    '列出指定目录下的所有文件和子目录的名称。这是探索文件系统结构的基础工具。功能包括：1. 验证特定文件是否存在；2. 获取目录结构概览，了解项目布局；3. 为后续的文件读取或写入操作获取准确的路径。注意：此工具仅列出当前层级的内容，不递归子目录。如果需要递归查找，需要结合代码逻辑或多次调用。返回结果是一个纯文本列表，每行一个文件名或目录名。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: listDirectoryOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => listDirectoryModelOutput(output),
  execute: async (params) => {
    const { path } = params;

    // 如果路径缺失，尝试使用当前目录或处理错误
    const targetPath = path || process.cwd();
    try {
      const files = await fs.readdir(targetPath);
      // info D5: 返回 toolOk 包装（不再返回纯字符串），让 outputSchema 能约束返回结构
      return toolOk({
        summary: '列出目录完成',
        details: {
          path: targetPath,
          entries: files,
          count: files.length,
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

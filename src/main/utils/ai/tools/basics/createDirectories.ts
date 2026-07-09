import * as z from 'zod';
import * as fs from 'fs/promises';
// info D5: 添加 outputSchema + toModelOutput，对齐 cherry-studio 范式
// info 目录创建结果不含敏感信息，toModelOutput 主要用于结构化和错误降级
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

/** 批量创建目录的单条结果 */
type CreateDirectoryResultItem = {
  /** 目录路径 */
  path: string;
  /** 是否成功 */
  ok: boolean;
  /** 错误信息 */
  error?: string;
};

/** createDirectories 工具参数类型 */
type CreateDirectoriesParams = {
  /** 要创建的文件夹绝对路径列表 */
  paths?: string[];
};

/** 工具参数定义 */
const parameters = z.object({
  paths: z.array(z.string()).min(1).describe('要创建的文件夹绝对路径列表'),
});

// info D5: 目录创建成功输出 Schema — 含批量统计和结果数组
const createDirectoriesSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.object({
    total: z.number().describe('总数量'),
    successCount: z.number().describe('成功数量'),
    failCount: z.number().describe('失败数量'),
    results: z.array(
      z.object({
        path: z.string().describe('目录路径'),
        ok: z.boolean().describe('是否成功'),
        error: z.string().optional().describe('错误信息'),
      }),
    ).describe('结果列表'),
  }),
});

// info D5: 目录创建错误输出 Schema — 参数缺失/IO 异常
const createDirectoriesErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 目录创建输出 Schema — union 表达成功/失败二态
export const createDirectoriesOutputSchema = z.union([
  createDirectoriesSuccessSchema,
  createDirectoriesErrorSchema,
]);

// info D5: 目录创建输出类型
export type CreateDirectoriesOutput = z.infer<typeof createDirectoriesOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isCreateDirectoriesError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化创建结果
function createDirectoriesModelOutput(output: unknown): ToolModelOutput {
  if (isCreateDirectoriesError(output)) {
    return { type: 'text', value: `创建文件夹失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 批量创建文件夹工具
 * 支持递归创建
 */
export const createDirectories: AnyAgentTool<CreateDirectoriesParams> = {
  name: 'createDirectories',
  description: '批量创建文件夹（支持递归创建）。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: createDirectoriesOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => createDirectoriesModelOutput(output),
  execute: async (params) => {
    const { paths } = params;

    try {
      if (!Array.isArray(paths) || paths.length === 0) {
        return toolError({ message: '缺少 paths' });
      }
      const results: CreateDirectoryResultItem[] = [];
      for (const dirPath of paths) {
        try {
          await fs.mkdir(dirPath, { recursive: true });
          results.push({ path: dirPath, ok: true });
        } catch (e) {
          results.push({
            path: dirPath,
            ok: false,
            error: e instanceof Error ? e.message : String(e),
          });
        }
      }
      const successCount = results.filter((r) => r.ok).length;
      // info D5: 返回 toolOk 包装（不再返回 JSON.stringify），让 outputSchema 能约束返回结构
      return toolOk({
        summary: '批量创建完成',
        details: {
          total: results.length,
          successCount,
          failCount: results.length - successCount,
          results,
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

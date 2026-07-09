import * as z from 'zod';
import * as fs from 'fs/promises';
// info D5: 添加 outputSchema + strict + toModelOutput，对齐 cherry-studio 范式
// info 路径检查结果不含敏感信息，toModelOutput 主要用于结构化和错误降级
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';

// info checkPathExists 输入参数：支持单个路径或批量路径检查
const parameters = z.object({
  path: z.string().describe('要检查的绝对路径（单个模式）').optional(),
  paths: z.array(z.string()).describe('要检查的绝对路径列表（批量模式）').optional(),
});

// info 批量检查结果
type CheckPathExistsResultItem = {
  path: string;
  exists: boolean;
};

// info 参数类型
type CheckPathExistsParams = {
  path?: string;
  paths?: string[];
};

// info D5: 路径检查成功输出 Schema — 宽松描述（details 形态：批量结果数组/单文件 exists 标记）
const checkPathExistsSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('检查结果详情（批量结果数组或单文件 exists 标记）'),
});

// info D5: 路径检查错误输出 Schema — 参数缺失
const checkPathExistsErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 路径检查输出 Schema — union 表达成功/失败二态
export const checkPathExistsOutputSchema = z.union([
  checkPathExistsSuccessSchema,
  checkPathExistsErrorSchema,
]);

// info D5: 路径检查输出类型
export type CheckPathExistsOutput = z.infer<typeof checkPathExistsOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isCheckPathExistsError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化检查结果
function checkPathExistsModelOutput(output: unknown): ToolModelOutput {
  if (isCheckPathExistsError(output)) {
    return { type: 'text', value: `路径检查失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info 检查指定的文件或目录是否存在
export const checkPathExists: AnyAgentTool<CheckPathExistsParams> = {
  name: 'checkPathExists',
  description: '检查指定的文件或目录是否存在。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述，给 provider 提供结构提示
  outputSchema: checkPathExistsOutputSchema,
  // info D5: 不启用 strict — details 形态多样（批量/单文件），强约束会导致 provider 困惑
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => checkPathExistsModelOutput(output),
  execute: async (params) => {
    const { path, paths } = params;

    try {
      // info 运行时验证：确保提供 path 或 paths
      if (
        (!Array.isArray(paths) || paths.length === 0) &&
        typeof path !== 'string'
      ) {
        return toolError({ message: '请提供 path（单个）或 paths（批量路径列表）' });
      }

      // info 批量检查
      if (Array.isArray(paths) && paths.length > 0) {
        const results: CheckPathExistsResultItem[] = await Promise.all(
          paths.map(async (p) => {
            try {
              await fs.access(p);
              return { path: p, exists: true };
            } catch {
              return { path: p, exists: false };
            }
          }),
        );
        // info D5: 返回 toolOk 包装（不再返回 JSON.stringify），让 outputSchema 能约束返回结构
        return toolOk({
          summary: '批量检查完成',
          details: { results },
        });
      }

      // info 单个检查
      if (typeof path !== 'string') {
        return toolError({ message: '缺少 path' });
      }

      try {
        await fs.access(path);
        return toolOk({ summary: '路径存在', details: { path, exists: true } });
      } catch {
        return toolOk({ summary: '路径不存在', details: { path, exists: false } });
      }
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

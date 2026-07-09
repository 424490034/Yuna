import * as z from 'zod';
import * as fs from 'fs/promises';
// info D5: 添加 outputSchema + toModelOutput，对齐 cherry-studio 范式
// info 删除操作输出不含敏感信息，toModelOutput 主要用于错误降级和结构化
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { requestConfirmation } from '../../utils/interaction';
import { assertToolFilePathAllowed } from '../_shared/policyBridge';
import { toolError, toolOk } from '../_shared/toolResult';

/**
 * deletePath 工具的参数类型定义
 */
type DeletePathParams = {
  /** 要删除的文件或目录的绝对路径（单个模式） */
  path?: string;
  /** 要删除的文件或目录的绝对路径列表（批量模式） */
  paths?: string[];
};

/**
 * 批量删除结果项
 */
type BatchDeleteResultItem = {
  /** 路径 */
  path: string;
  /** 是否成功 */
  ok: boolean;
  /** 错误信息 */
  error?: string;
};

/**
 * deletePath 工具的输入参数 Schema
 * 支持单个路径删除或批量删除
 */
const parameters = z.object({
  path: z.string().describe('要删除的文件或目录的绝对路径（单个模式）').optional(),
  paths: z.array(z.string()).describe('要删除的文件或目录的绝对路径列表（批量模式）').optional(),
});

// info D5: 路径删除成功输出 Schema — 宽松描述（details 形态：批量统计/单文件路径）
const deletePathSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('删除结果详情（批量统计或单文件路径）'),
});

// info D5: 路径删除错误输出 Schema — 路径校验/用户取消/IO 异常
const deletePathErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
  details: z.unknown().optional().describe('相关上下文（paths/path 等）'),
});

// info D5: 路径删除输出 Schema — union 表达成功/失败二态
export const deletePathOutputSchema = z.union([
  deletePathSuccessSchema,
  deletePathErrorSchema,
]);

// info D5: 路径删除输出类型
export type DeletePathOutput = z.infer<typeof deletePathOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isDeletePathError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化删除结果
function deletePathModelOutput(output: unknown): ToolModelOutput {
  if (isDeletePathError(output)) {
    return { type: 'text', value: `删除路径失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 删除指定的文件或目录工具
 * 这是一个危险操作，请谨慎使用
 * 支持递归删除目录
 */
export const deletePath: AnyAgentTool<DeletePathParams> = {
  name: 'deletePath',
  description:
    '删除指定的文件或目录。这是一个危险操作，请谨慎使用。支持递归删除目录。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述（details 形态多样），给 provider 提供结构提示
  outputSchema: deletePathOutputSchema,
  // info D5: 不启用 strict — details 形态多样（批量/单文件），强约束会导致 provider 困惑
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => deletePathModelOutput(output),
  execute: async (params: DeletePathParams): Promise<unknown> => {
    const { path, paths } = params;
    try {
      // 运行时验证：确保提供 path 或 paths
      if (
        (!Array.isArray(paths) || paths.length === 0) &&
        typeof path !== 'string'
      ) {
        return toolError({
          message: '请提供 path（单个）或 paths（批量路径列表）',
        });
      }

      // 批量删除
      if (Array.isArray(paths) && paths.length > 0) {
        try {
          // 执行路径安全检查
          for (const p of paths) {
            await assertToolFilePathAllowed(p, 'delete');
          }
        } catch (e) {
          // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
          const message = e instanceof Error ? e.message : String(e);
          return toolError({
            message,
            details: { paths },
          });
        }

        const confirmed = await requestConfirmation(
          `是否确认批量删除以下路径? 此操作不可恢复！\n${paths
            .map((p) => `- ${p}`)
            .join('\n')}`,
          { operation: 'deletePath', paths },
          { timeoutMs: 10000, defaultValue: false },
        );

        if (!confirmed) {
          return toolError({ message: '用户取消了批量删除操作' });
        }

        const results: BatchDeleteResultItem[] = [];
        for (const itemPath of paths) {
          try {
            await fs.rm(itemPath, { recursive: true, force: true });
            results.push({ path: itemPath, ok: true });
          } catch (e) {
            results.push({
              path: itemPath,
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }
        const successCount = results.filter((r) => r.ok).length;
        return toolOk({
          summary: '批量删除完成',
          details: {
            total: results.length,
            successCount,
            failCount: results.length - successCount,
            results,
          },
        });
      }

      // 单个删除
      if (typeof path !== 'string') {
        return toolError({ message: '缺少 path' });
      }

      try {
        // 执行路径安全检查
        await assertToolFilePathAllowed(path, 'delete');
      } catch (e) {
        // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
        const message = e instanceof Error ? e.message : String(e);
        return toolError({
          message,
          details: { path },
        });
      }

      const confirmed = await requestConfirmation(
        `是否确认删除: ${path}? 此操作不可恢复！`,
        { operation: 'deletePath', path },
        { timeoutMs: 10000, defaultValue: false },
      );

      if (!confirmed) {
        return toolError({ message: `用户取消了删除操作` });
      }

      await fs.rm(path, { recursive: true, force: true });
      return toolOk({ summary: '删除完成', details: { path } });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

import * as z from 'zod';
import * as fs from 'fs/promises';
import * as pathMod from 'path';
// info D5: 添加 outputSchema + toModelOutput，对齐 cherry-studio 范式
// info 移动操作输出不含敏感信息，toModelOutput 主要用于错误降级和结构化
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { requestConfirmation } from '../../utils/interaction';
import { assertToolFilePathAllowed } from '../_shared/policyBridge';
import { toolError, toolOk } from '../_shared/toolResult';

/**
 * 单条移动项参数类型
 */
type MoveItem = {
  /** 源文件或目录的绝对路径 */
  source: string;
  /** 目标路径的绝对路径 */
  destination: string;
};

/**
 * movePath 工具的参数类型定义
 */
type MovePathParams = {
  /** 源文件或目录的绝对路径（单条模式） */
  source?: string;
  /** 目标路径的绝对路径（单条模式） */
  destination?: string;
  /** 批量移动列表（批量模式） */
  items?: MoveItem[];
};

/**
 * 批量移动结果项
 */
type BatchMoveResultItem = {
  /** 源路径 */
  source: string;
  /** 目标路径 */
  destination: string;
  /** 是否成功 */
  ok: boolean;
  /** 错误信息 */
  error?: string;
};

/**
 * 单条移动参数 Schema
 */
const moveItemSchema = z.object({
  source: z.string().describe('源文件或目录的绝对路径'),
  destination: z.string().describe('目标路径的绝对路径'),
});

/**
 * movePath 工具的输入参数 Schema
 * 支持单条移动或批量移动
 */
const parameters = z.object({
  source: z.string().describe('源文件或目录的绝对路径（单条模式）').optional(),
  destination: z.string().describe('目标路径的绝对路径（单条模式）').optional(),
  items: z.array(moveItemSchema).describe('批量移动列表（批量模式）').optional(),
});

// info D5: 路径移动成功输出 Schema — 宽松描述（details 形态：批量统计/单条 source+destination）
const movePathSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('移动结果详情（批量统计或单条 source+destination）'),
});

// info D5: 路径移动错误输出 Schema — 路径校验/用户取消/IO 异常
const movePathErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
  details: z.unknown().optional().describe('相关上下文（items/source+destination 等）'),
});

// info D5: 路径移动输出 Schema — union 表达成功/失败二态
export const movePathOutputSchema = z.union([
  movePathSuccessSchema,
  movePathErrorSchema,
]);

// info D5: 路径移动输出类型
export type MovePathOutput = z.infer<typeof movePathOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isMovePathError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化移动结果
function movePathModelOutput(output: unknown): ToolModelOutput {
  if (isMovePathError(output)) {
    return { type: 'text', value: `移动路径失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 移动或重命名文件/目录工具
 * 如果目标路径的父目录不存在，会自动创建
 */
export const movePath: AnyAgentTool<MovePathParams> = {
  name: 'movePath',
  description:
    '移动或重命名文件/目录。如果目标路径的父目录不存在，会自动创建。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述（details 形态多样），给 provider 提供结构提示
  outputSchema: movePathOutputSchema,
  // info D5: 不启用 strict — details 形态多样（批量/单条），强约束会导致 provider 困惑
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => movePathModelOutput(output),
  execute: async (params: MovePathParams): Promise<unknown> => {
    const { source, destination, items } = params;
    try {
      // 运行时验证：确保提供 source+destination 或 items
      if (
        (!Array.isArray(items) || items.length === 0) &&
        (typeof source !== 'string' || typeof destination !== 'string')
      ) {
        return toolError({
          message: '请提供 source+destination（单条）或 items（批量移动列表）',
        });
      }

      // 批量移动
      if (Array.isArray(items) && items.length > 0) {
        try {
          for (const item of items) {
            assertToolFilePathAllowed(item.source);
            assertToolFilePathAllowed(item.destination);
          }
        } catch (e) {
          // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
          const message = e instanceof Error ? e.message : String(e);
          return toolError({
            message,
            details: { items },
          });
        }

        const existsDestinations: string[] = [];
        for (const item of items) {
          try {
            await fs.access(item.destination);
            existsDestinations.push(item.destination);
          } catch {
            // 目标不存在，允许继续
          }
        }

        if (existsDestinations.length > 0) {
          const confirmed = await requestConfirmation(
            `以下目标路径已存在，批量移动将覆盖它们，是否继续?\n${existsDestinations
              .map((p) => `- ${p}`)
              .join('\n')}`,
            {
              operation: 'movePath',
              itemsCount: items.length,
              existsDestinations,
            },
            { timeoutMs: 10000, defaultValue: false },
          );
          if (!confirmed) {
            return toolError({ message: '用户取消了批量移动操作' });
          }
        }

        const results: BatchMoveResultItem[] = [];
        for (const item of items) {
          try {
            await fs.mkdir(pathMod.dirname(item.destination), {
              recursive: true,
            });
            await fs.rename(item.source, item.destination);
            results.push({
              source: item.source,
              destination: item.destination,
              ok: true,
            });
          } catch (e) {
            results.push({
              source: item.source,
              destination: item.destination,
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }

        const successCount = results.filter((r) => r.ok).length;
        return toolOk({
          summary: '批量移动完成',
          details: {
            total: results.length,
            successCount,
            failCount: results.length - successCount,
            results,
          },
        });
      }

      // 单条移动
      if (typeof source !== 'string' || typeof destination !== 'string') {
        return toolError({ message: '缺少 source 或 destination' });
      }

      try {
        // 执行路径安全检查
        await assertToolFilePathAllowed(source, 'read');
        await assertToolFilePathAllowed(destination, 'write');
      } catch (e) {
        // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
        const message = e instanceof Error ? e.message : String(e);
        return toolError({
          message,
          details: { source, destination },
        });
      }

      try {
        await fs.access(destination);
        // 目标路径已存在，需要用户确认
        const confirmed = await requestConfirmation(
          `目标路径已存在: ${destination}。移动操作将覆盖它，是否继续?`,
          { operation: 'movePath', source, destination },
          { timeoutMs: 10000, defaultValue: false },
        );
        if (!confirmed) {
          return toolError({ message: '用户取消了移动操作' });
        }
      } catch {
        // 目标不存在，安全继续
      }

      // 确保目标目录存在
      await fs.mkdir(pathMod.dirname(destination), { recursive: true });
      await fs.rename(source, destination);
      return toolOk({ summary: '移动完成', details: { source, destination } });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

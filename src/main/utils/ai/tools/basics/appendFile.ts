import * as z from 'zod';
import * as fs from 'fs/promises';
import * as pathMod from 'path';
// info D5: 添加 outputSchema + toModelOutput，对齐 cherry-studio 范式
// info 追加操作输出不含敏感信息，toModelOutput 主要用于错误降级和结构化
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { assertToolFilePathAllowed } from '../_shared/policyBridge';
import { toolError, toolOk } from '../_shared/toolResult';

// info 单条追加参数
const appendItemSchema = z.object({
  path: z.string().describe('要追加内容的文件绝对路径'),
  content: z.string().describe('要追加的文本内容'),
});

// info appendFile 输入参数：支持单文件追加或批量追加
const parameters = z.object({
  path: z.string().describe('要追加内容的文件绝对路径（单文件模式）').optional(),
  content: z.string().describe('要追加的文本内容（单文件模式）').optional(),
  files: z.array(appendItemSchema).describe('批量追加文件列表（批量模式）').optional(),
});

// info 批量追加结果
type BatchAppendResultItem = {
  path: string;
  ok: boolean;
  error?: string;
};

// info 参数类型
type AppendFileParams = {
  path?: string;
  content?: string;
  files?: Array<{ path: string; content: string }>;
};

// info D5: 文件追加成功输出 Schema — 宽松描述（details 形态：批量统计/单文件路径+字节数）
const appendFileSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('追加结果详情（批量统计或单文件路径+字节数）'),
});

// info D5: 文件追加错误输出 Schema — 路径校验/IO 异常
const appendFileErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 文件追加输出 Schema — union 表达成功/失败二态
export const appendFileOutputSchema = z.union([
  appendFileSuccessSchema,
  appendFileErrorSchema,
]);

// info D5: 文件追加输出类型
export type AppendFileOutput = z.infer<typeof appendFileOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isAppendFileError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到追加结果
function appendFileModelOutput(output: unknown): ToolModelOutput {
  if (isAppendFileError(output)) {
    return { type: 'text', value: `追加内容失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

// info 向指定文件末尾追加文本内容
export const appendFile: AnyAgentTool<AppendFileParams> = {
  name: 'appendFile',
  description: '向指定文件末尾追加文本内容。如果文件不存在，将创建新文件。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述（details 形态多样），给 provider 提供结构提示
  outputSchema: appendFileOutputSchema,
  // info D5: 不启用 strict — details 形态多样（批量/单文件），强约束会导致 provider 困惑
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => appendFileModelOutput(output),
  execute: async (params) => {
    const { path, content, files } = params;

    try {
      // info 运行时验证：确保提供 path+content 或 files
      if (
        (!Array.isArray(files) || files.length === 0) &&
        (typeof path !== 'string' || typeof content !== 'string')
      ) {
        return toolError({
          message: '请提供 path+content（单文件）或 files（批量文件列表）',
        });
      }

      // info 批量追加
      if (Array.isArray(files) && files.length > 0) {
        const results: BatchAppendResultItem[] = [];
        for (const item of files) {
          try {
            // info 执行路径安全检查
            const resolvedPath = await assertToolFilePathAllowed(
              item.path,
              'write',
            );
            await fs.mkdir(pathMod.dirname(resolvedPath), { recursive: true });
            await fs.appendFile(resolvedPath, item.content, 'utf-8');
            results.push({ path: item.path, ok: true });
          } catch (e) {
            results.push({
              path: item.path,
              ok: false,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }

        const successCount = results.filter((r) => r.ok).length;
        return toolOk({
          summary: '批量追加完成',
          details: {
            total: results.length,
            successCount,
            failCount: results.length - successCount,
            results,
          },
        });
      }

      // info 单文件追加
      if (typeof path !== 'string' || typeof content !== 'string') {
        return toolError({ message: '缺少 path 或 content' });
      }
      // info 执行路径安全检查
      const resolvedPath = await assertToolFilePathAllowed(path, 'write');
      await fs.mkdir(pathMod.dirname(resolvedPath), { recursive: true });
      await fs.appendFile(resolvedPath, content, 'utf-8');
      return toolOk({
        summary: '追加完成',
        details: { path, bytes: Buffer.byteLength(content, 'utf8') },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

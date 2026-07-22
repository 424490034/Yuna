import * as z from 'zod';
import * as fs from 'fs/promises';
// info D5: 添加 outputSchema + toModelOutput，对齐 cherry-studio 范式
// info 文件内容可能含敏感信息（密钥/配置），toModelOutput 控制模型视图
// info 注：readFile 返回形态多样（批量/单文件/全文），outputSchema 用宽松描述，strict 不启用
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { assertToolFilePathAllowed } from '../_shared/policyBridge';
import { truncateText } from '../_shared/truncateText';
import { toolError, toolOk } from '../_shared/toolResult';
import { ocrImageToText } from '../../../aiRuntime/core/ocrImageToText';

/** 批量读取结果项 */
type BatchReadResultItem = {
  /** 文件路径 */
  path: string;
  /** 是否成功 */
  ok: boolean;
  /** 文件内容 */
  content?: string;
  /** 是否被截断 */
  truncated?: boolean;
  /** 原始长度 */
  originalLength?: number;
  /** 错误信息 */
  error?: string;
};

/** 单文件读取结果（带行号信息） */
type SingleFileReadResult = {
  /** 文件路径 */
  path: string;
  /** 文件内容 */
  content: string;
  /** 读取的行数 */
  lines: number;
  /** 文件总行数 */
  totalLines: number;
  /** 是否被截断 */
  truncated: boolean;
  /** 起始行号 */
  offset: number;
  /** 读取行数限制 */
  limit: number;
};

/** readFile 工具参数类型 */
type ReadFileParams = {
  /** 要读取文件的绝对路径（单文件模式） */
  path?: string;
  /** 要读取文件的绝对路径列表（批量模式） */
  paths?: string[];
  /** 起始行号（1-based），默认从第 1 行开始。仅单文件模式有效 */
  offset?: number;
  /** 读取的最大行数。仅单文件模式有效 */
  limit?: number;
  /** 每个文件最多返回的字符数（默认 200000） */
  maxCharsPerFile?: number;
  /** 单文件模式是否返回结构化元数据（默认 false） */
  returnMeta?: boolean;
};

/** 工具参数定义 */
const parameters = z.object({
  path: z.string().describe('要读取文件的绝对路径（单文件模式）').optional(),
  paths: z
    .array(z.string())
    .describe('要读取文件的绝对路径列表（批量模式）')
    .optional(),
  offset: z
    .number()
    .describe('起始行号（1-based），默认从第 1 行开始。仅单文件模式有效。')
    .optional(),
  limit: z.number().describe('读取的最大行数。仅单文件模式有效。').optional(),
  maxCharsPerFile: z
    .number()
    .describe('每个文件最多返回的字符数（默认 200000）。')
    .optional(),
  returnMeta: z
    .boolean()
    .describe('单文件模式是否返回结构化元数据（默认 false）。')
    .optional(),
});

// info D5: 文件读取成功输出 Schema — 宽松描述（details 形态多样：批量/单文件/全文）
// info details 用 unknown，因为批量模式返回 { total, successCount, failCount, results }
// info 单文件模式返回 SingleFileReadResult { path, content, lines, totalLines, ... }
const readFileSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('读取结果详情（批量/单文件形态不同）'),
});

// info D5: 文件读取错误输出 Schema — 路径校验/IO 异常
const readFileErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 文件读取输出 Schema — union 表达成功/失败二态
export const readFileOutputSchema = z.union([
  readFileSuccessSchema,
  readFileErrorSchema,
]);

// info D5: 文件读取输出类型
export type ReadFileOutput = z.infer<typeof readFileOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isReadFileError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到读取结果
function readFileModelOutput(output: unknown): ToolModelOutput {
  if (isReadFileError(output)) {
    return { type: 'text', value: `读取文件失败: ${output.message}` };
  }
  // info 成功时透传 details（批量结果数组或单文件结构化对象）
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 读取文件指定行范围
 * @param filePath - 文件路径
 * @param offset - 起始行号
 * @param limit - 行数限制
 * @returns 行内容、总行数和起始索引
 */
async function readFileLines(
  filePath: string,
  offset: number,
  limit: number,
): Promise<{ lines: string[]; totalLines: number; startIndex: number }> {
  const content = await fs.readFile(filePath, 'utf-8');
  const allLines = content.split('\n');
  const totalLines = allLines.length;
  const startIndex = Math.max(0, offset - 1);
  const endIndex =
    limit > 0 ? Math.min(startIndex + limit, totalLines) : totalLines;
  const lines = allLines.slice(startIndex, endIndex);

  return { lines, totalLines, startIndex };
}

/** 图片文件扩展名集合 */
const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.bmp',
  '.webp',
  '.tiff',
  '.tif',
]);

/**
 * 判断文件路径是否为图片文件
 */
function isImageFile(filePath: string): boolean {
  const ext = filePath.toLowerCase().split('.').pop();
  return ext ? IMAGE_EXTENSIONS.has(`.${ext}`) : false;
}

/**
 * 从文件系统中读取指定文件的文本内容工具
 * 支持 UTF-8 编码，支持行号偏移和限制，支持批量读取
 */
export const readFile: AnyAgentTool<ReadFileParams> = {
  name: 'readFile',
  description:
    '从文件系统中读取指定文件的文本内容 (UTF-8 编码)。支持行号偏移和限制，支持批量读取。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述（details 形态多样），给 provider 提供结构提示
  outputSchema: readFileOutputSchema,
  // info D5: 不启用 strict — details 形态多样（批量/单文件/全文），强约束会导致 provider 困惑
  // strict: false,  （默认即 false，省略）
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => readFileModelOutput(output),
  execute: async (params) => {
    // info D5: returnMeta 不再需要（统一返回 toolOk 包装，始终带元数据）
    const { path, paths, offset, limit, maxCharsPerFile } = params;

    try {
      // 运行时验证：确保提供 path 或 paths
      if (
        (!Array.isArray(paths) || paths.length === 0) &&
        typeof path !== 'string'
      ) {
        return toolError({
          message: '请提供 path（单文件）或 paths（批量路径列表）',
        });
      }

      const budget = maxCharsPerFile ?? 200_000;

      // 批量读取
      if (Array.isArray(paths) && paths.length > 0) {
        const results: BatchReadResultItem[] = [];
        for (const itemPath of paths) {
          try {
            // 执行路径安全检查
            const resolvedPath = await assertToolFilePathAllowed(
              itemPath,
              'read',
            );

            // 图片文件 → OCR 提取文字
            if (isImageFile(itemPath)) {
              try {
                const ocrText = await ocrImageToText(resolvedPath);
                if (ocrText) {
                  const truncated = truncateText({ text: ocrText, maxChars: budget });
                  results.push({
                    path: itemPath,
                    ok: true,
                    content: truncated.text,
                    truncated: truncated.truncated,
                    originalLength: truncated.originalLength,
                  });
                  continue; // 跳过普通文件读取
                }
              } catch {
                // OCR 失败时降级为普通文本读取
              }
            }

            const content = await fs.readFile(resolvedPath, 'utf-8');
            const truncated = truncateText({ text: content, maxChars: budget });
            results.push({
              path: itemPath,
              ok: true,
              content: truncated.text,
              truncated: truncated.truncated,
              originalLength: truncated.originalLength,
            });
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
          summary: '批量读取完成',
          details: {
            total: results.length,
            successCount,
            failCount: results.length - successCount,
            results,
          },
        });
      }

      // 单文件读取
      if (typeof path !== 'string') {
        return toolError({ message: '缺少 path' });
      }

      // 执行路径安全检查
      const resolvedPath = await assertToolFilePathAllowed(path, 'read');

      // 图片文件 → OCR 提取文字
      if (isImageFile(path)) {
        try {
          const ocrText = await ocrImageToText(resolvedPath);
          if (ocrText) {
            const truncated = truncateText({ text: ocrText, maxChars: budget });
            return toolOk({
              summary: '已完成图片 OCR 文字识别',
              details: {
                path,
                content: truncated.text,
                truncated: truncated.truncated,
                originalLength: truncated.originalLength,
                keptLength: truncated.keptLength,
                lines: truncated.text.split('\n').length,
                totalLines: 1,
                offset: 1,
                limit: 1,
              },
            });
          }
        } catch {
          // OCR 失败时降级为普通文本读取
        }
      }

      // 检查是否需要按行读取
      const startLine = offset && offset > 0 ? Math.floor(offset) : 1;
      const lineLimit = limit && limit > 0 ? Math.floor(limit) : 0;
      const useLineMode = startLine > 1 || lineLimit > 0;

      if (useLineMode) {
        const { lines, totalLines, startIndex } = await readFileLines(
          resolvedPath,
          startLine,
          lineLimit,
        );
        const resultContent = lines.join('\n');
        const truncated = truncateText({
          text: resultContent,
          maxChars: budget,
        });
        const outputLines = truncated.text.split('\n').length;
        const isTruncated =
          truncated.truncated ||
          (lineLimit > 0 && startIndex + lineLimit < totalLines);

        let finalContent = truncated.text;
        if (isTruncated && !truncated.truncated) {
          finalContent += `\n\n[Showing lines ${startLine}-${startLine + outputLines - 1} of ${totalLines}. Use offset=${startLine + outputLines} to continue.]`;
        }

        return toolOk({
          summary: '读取完成',
          details: {
            path,
            content: finalContent,
            lines: outputLines,
            totalLines,
            truncated: isTruncated,
            offset: startLine,
            limit: lineLimit > 0 ? lineLimit : totalLines - startLine + 1,
          } as SingleFileReadResult,
        });
      }

      // 全文读取
      // info D5: 统一返回 toolOk 包装（不再返回纯字符串），让 outputSchema 能约束返回结构
      const content = await fs.readFile(resolvedPath, 'utf-8');
      const truncated = truncateText({ text: content, maxChars: budget });
      const totalLines = content.split('\n').length;
      return toolOk({
        summary: '读取完成',
        details: {
          path,
          content: truncated.text,
          truncated: truncated.truncated,
          originalLength: truncated.originalLength,
          keptLength: truncated.keptLength,
          lines: truncated.text.split('\n').length,
          totalLines,
          offset: 1,
          limit: totalLines,
        } as SingleFileReadResult,
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

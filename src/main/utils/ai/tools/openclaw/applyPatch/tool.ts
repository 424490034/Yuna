import * as z from 'zod';
import fs from 'node:fs/promises';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { toFileRefText } from '../utils/fileRef';

/**
 * ApplyPatch 工具参数 Schema
 */
export const applyPatchSchema = z.object({
  filePath: z.string().describe('要应用补丁的文件绝对路径'),
  patch: z.string().describe('补丁内容（unified diff 格式）'),
  strip: z.number().default(1).describe('路径前缀去除层数，默认 1'),
  dryRun: z.boolean().optional().describe('是否只预览不实际应用，默认 false'),
  reverse: z.boolean().optional().describe('是否反向应用补丁（撤销），默认 false'),
  backup: z.boolean().optional().describe('是否创建备份文件，默认 true'),
  encoding: z.string().optional().describe('文件编码，默认 utf-8'),
  maxFileSize: z.number().default(10 * 1024 * 1024).describe('最大文件大小限制（字节），默认 10MB'),
});

/**
 * ApplyPatch 工具参数类型
 */
export type ApplyPatchParams = z.infer<typeof applyPatchSchema>;

/**
 * 补丁块接口
 */
interface PatchHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: string[];
}

/**
 * 解析补丁内容
 * @param patchContent 补丁内容
 * @returns 补丁块数组
 */
function parsePatch(patchContent: string): PatchHunk[] {
  const hunks: PatchHunk[] = [];
  const lines = patchContent.split('\n');

  let currentHunk: PatchHunk | null = null;

  for (const line of lines) {
    // 匹配 @@ -start,count +start,count @@ 格式
    const hunkMatch = line.match(
      /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/,
    );

    if (hunkMatch) {
      if (currentHunk) {
        hunks.push(currentHunk);
      }

      currentHunk = {
        oldStart: parseInt(hunkMatch[1], 10),
        oldLines: hunkMatch[2] ? parseInt(hunkMatch[2], 10) : 1,
        newStart: parseInt(hunkMatch[3], 10),
        newLines: hunkMatch[4] ? parseInt(hunkMatch[4], 10) : 1,
        lines: [],
      };
    } else if (currentHunk) {
      // 收集补丁行（以空格、+、- 开头的行）
      if (
        line.startsWith(' ') ||
        line.startsWith('+') ||
        line.startsWith('-') ||
        line === ''
      ) {
        currentHunk.lines.push(line);
      }
    }
  }

  if (currentHunk) {
    hunks.push(currentHunk);
  }

  return hunks;
}

/**
 * 应用单个补丁块
 * @param fileLines 文件行数组
 * @param hunk 补丁块
 * @param reverse 是否反向应用
 * @returns 应用后的文件行数组
 */
function applyHunk(
  fileLines: string[],
  hunk: PatchHunk,
  reverse: boolean,
): string[] {
  const result: string[] = [];
  let fileIndex = hunk.oldStart - 1;

  for (const patchLine of hunk.lines) {
    if (patchLine === '') {
      // 空行视为上下文行
      if (fileIndex < fileLines.length) {
        result.push(fileLines[fileIndex]);
        fileIndex++;
      }
    } else if (patchLine.startsWith(' ')) {
      // 上下文行
      if (fileIndex < fileLines.length) {
        result.push(fileLines[fileIndex]);
        fileIndex++;
      }
    } else if (patchLine.startsWith('+')) {
      // 添加行（反向时跳过）
      if (!reverse) {
        result.push(patchLine.substring(1));
      }
    } else if (patchLine.startsWith('-')) {
      // 删除行（反向时添加）
      if (reverse) {
        result.push(patchLine.substring(1));
      } else {
        fileIndex++;
      }
    }
  }

  // 添加剩余的文件行
  while (fileIndex < fileLines.length) {
    result.push(fileLines[fileIndex]);
    fileIndex++;
  }

  return result;
}

/**
 * OpenClaw ApplyPatch 工具
 * 应用 unified diff 格式的补丁到文件
 */
export const openclawApplyPatchTool: AnyAgentTool<ApplyPatchParams> = {
  name: 'openclawApplyPatch',
  description: `OpenClaw ApplyPatch：应用 unified diff 格式的补丁到文件。

## 功能
- 应用 unified diff 格式的补丁
- 支持预览模式（dry run）
- 支持反向应用（撤销补丁）
- 支持自动备份

## 补丁格式
补丁内容应使用 unified diff 格式，例如：
\`\`\`diff
--- a/file.txt
+++ b/file.txt
@@ -1,3 +1,3 @@
 line1
-old line
+new line
 line3
\`\`\`

## 使用场景
- 应用代码补丁
- 批量修改文件
- 撤销之前的修改`,
  parameters: applyPatchSchema,
  execute: async (params: ApplyPatchParams) => {
    const {
      filePath,
      patch,
      dryRun,
      reverse,
      backup,
      encoding,
      maxFileSize,
    } = params;

    // 解析文件路径
    const resolvedPath = resolvePath(filePath);

    aiLogger.info(`Apply patch: file="${resolvedPath}", dryRun=${dryRun}`);

    try {
      // 检查文件是否存在
      const stats = await fs.stat(resolvedPath);
      if (!stats.isFile()) {
        return {
          success: false,
          error: '指定路径不是文件',
          filePath: resolvedPath,
        };
      }

      // 检查文件大小
      if (stats.size > maxFileSize) {
        return {
          success: false,
          error: `文件过大 (${stats.size} 字节)，超过限制 (${maxFileSize} 字节)`,
          filePath: resolvedPath,
        };
      }

      // 读取文件内容
      const fileEncoding = encoding || 'utf-8';
      const content = await fs.readFile(resolvedPath, {
        encoding: fileEncoding as BufferEncoding,
      });
      const fileLines = content.split('\n');

      // 解析补丁
      const hunks = parsePatch(patch);

      if (hunks.length === 0) {
        return {
          success: false,
          error: '未找到有效的补丁块',
          filePath: resolvedPath,
        };
      }

      // 应用补丁
      let resultLines = [...fileLines];

      for (const hunk of hunks) {
        resultLines = applyHunk(resultLines, hunk, reverse === true);
      }

      // 预览模式
      if (dryRun) {
        return {
          success: true,
          dryRun: true,
          filePath: resolvedPath,
          hunksApplied: hunks.length,
          oldLineCount: fileLines.length,
          newLineCount: resultLines.length,
          preview: resultLines.slice(0, 50).join('\n'),
          message: `将应用 ${hunks.length} 个补丁块`,
        };
      }

      // 创建备份
      if (backup !== false) {
        const backupPath = `${resolvedPath}.backup-${Date.now()}`;
        await fs.copyFile(resolvedPath, backupPath);
        aiLogger.info(`Created backup: ${backupPath}`);
      }

      // 写入新内容
      const newContent = resultLines.join('\n');
      await fs.writeFile(resolvedPath, newContent, {
        encoding: fileEncoding as BufferEncoding,
      });

      aiLogger.info(
        `Applied patch to ${resolvedPath}: ${hunks.length} hunks, ${fileLines.length} -> ${resultLines.length} lines`,
      );

      return {
        success: true,
        filePath: resolvedPath,
        file: toFileRefText({ absolutePath: resolvedPath, kind: 'TEXT' }),
        hunksApplied: hunks.length,
        oldLineCount: fileLines.length,
        newLineCount: resultLines.length,
        message: `成功应用 ${hunks.length} 个补丁块`,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Apply patch failed: ${errorMsg}`);

      return {
        success: false,
        error: errorMsg,
        filePath: resolvedPath,
      };
    }
  },
};

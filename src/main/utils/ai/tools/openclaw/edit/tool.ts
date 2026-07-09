import * as z from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { toFileRefText } from '../utils/fileRef';

/**
 * Edit 工具参数 Schema
 */
export const editSchema = z.object({
  filePath: z.string().describe('要编辑的文件绝对路径'),
  oldText: z.string().describe('要查找并替换的原始文本（必须完全匹配）'),
  newText: z.string().describe('替换后的新文本'),
  startLine: z.number().describe('可选：从哪一行开始搜索（1-based）').optional(),
  endLine: z.number().describe('可选：到哪一行结束搜索（1-based）').optional(),
  replaceAll: z.boolean().describe('是否替换所有匹配项，默认 false').optional(),
  encoding: z.string().describe('文件编码，默认 utf-8').optional(),
  dryRun: z.boolean().describe('是否只预览不实际修改，默认 false').optional(),
  createIfNotExists: z.boolean().describe('文件不存在时是否创建，默认 false').optional(),
  backup: z.boolean().describe('是否创建备份文件，默认 true').optional(),
  maxFileSize: z.number().default(10 * 1024 * 1024).describe('最大文件大小限制（字节），默认 10MB'),
});

/**
 * Edit 工具参数类型
 */
export type EditToolParams = z.infer<typeof editSchema>;

/**
 * OpenClaw Edit 工具
 * 文件内容编辑工具，支持精确查找替换
 */
export const openclawEditTool: AnyAgentTool<EditToolParams> = {
  name: 'openclawEdit',
  description: `OpenClaw Edit：文件内容编辑工具。

## 功能
- 精确查找并替换文件中的文本内容
- 支持行范围限制搜索
- 支持替换所有匹配项
- 支持文件不存在时创建
- 支持备份原文件

## 使用场景
- 修改代码文件中的特定函数或变量
- 更新配置文件中的配置项
- 批量替换文件中的文本

## 注意事项
- oldText 必须与文件中的内容完全匹配（包括空格和换行）
- 建议先使用 dryRun: true 预览修改结果
- 大文件修改会自动创建备份`,
  parameters: editSchema,
  execute: async (params: EditToolParams) => {
    const {
      filePath,
      oldText,
      newText,
      startLine,
      endLine,
      replaceAll,
      encoding,
      dryRun,
      createIfNotExists,
      backup,
      maxFileSize,
    } = params;

    // 解析并验证路径
    const resolvedPath = resolvePath(filePath);

    // 检查文件是否存在
    let fileExists = false;
    try {
      const stats = await fs.stat(resolvedPath);
      fileExists = stats.isFile();
    } catch {
      fileExists = false;
    }

    // 文件不存在时的处理
    if (!fileExists) {
      if (createIfNotExists) {
        // 创建新文件
        if (dryRun) {
          return {
            success: true,
            dryRun: true,
            action: 'create',
            filePath: resolvedPath,
            message: '将创建新文件',
          };
        }

        // 确保目录存在
        const dir = path.dirname(resolvedPath);
        await fs.mkdir(dir, { recursive: true });

        // 写入新文件
        await fs.writeFile(resolvedPath, newText, { encoding: (encoding || 'utf-8') as BufferEncoding });

        aiLogger.info(`Created new file: ${resolvedPath}`);

        return {
          success: true,
          action: 'create',
          filePath: resolvedPath,
          file: toFileRefText({ absolutePath: resolvedPath, kind: 'TEXT' }),
          message: '文件创建成功',
        };
      }

      return {
        success: false,
        error: `文件不存在: ${resolvedPath}`,
        filePath: resolvedPath,
      };
    }

    // 检查文件大小
    const stats = await fs.stat(resolvedPath);
    if (stats.size > maxFileSize) {
      return {
        success: false,
        error: `文件过大 (${stats.size} 字节)，超过限制 (${maxFileSize} 字节)`,
        filePath: resolvedPath,
      };
    }

    // 读取文件内容
    const fileEncoding = encoding || 'utf-8';
    const content = await fs.readFile(resolvedPath, { encoding: fileEncoding as BufferEncoding });

    // 如果指定了行范围，提取目标区域
    let searchContent = content;
    let beforeContent = '';
    let afterContent = '';
    let lineOffset = 0;

    if (startLine !== undefined || endLine !== undefined) {
      const lines = content.split('\n');
      const start = Math.max(1, startLine || 1) - 1;
      const end = endLine !== undefined ? Math.min(lines.length, endLine) : lines.length;

      beforeContent = lines.slice(0, start).join('\n');
      if (beforeContent && start > 0) {
        beforeContent += '\n';
      }
      searchContent = lines.slice(start, end).join('\n');
      if (end < lines.length) {
        afterContent = '\n' + lines.slice(end).join('\n');
      }
      lineOffset = start;
    }

    // 检查是否找到匹配
    if (!searchContent.includes(oldText)) {
      return {
        success: false,
        error: '未找到要替换的文本',
        filePath: resolvedPath,
        hint: '请确保 oldText 与文件内容完全匹配（包括空格、缩进和换行）',
      };
    }

    // 执行替换
    let newSearchContent: string;
    let replaceCount: number;

    if (replaceAll) {
      // 替换所有匹配项
      const matches = searchContent.split(oldText);
      replaceCount = matches.length - 1;
      newSearchContent = searchContent.split(oldText).join(newText);
    } else {
      // 只替换第一个匹配项
      const index = searchContent.indexOf(oldText);
      if (index === -1) {
        return {
          success: false,
          error: '未找到要替换的文本',
          filePath: resolvedPath,
        };
      }
      newSearchContent = searchContent.replace(oldText, newText);
      replaceCount = 1;
    }

    // 计算修改位置
    const oldIndex = searchContent.indexOf(oldText);
    const lineNumber = lineOffset + searchContent.substring(0, oldIndex).split('\n').length;

    // 预览模式
    if (dryRun) {
      return {
        success: true,
        dryRun: true,
        filePath: resolvedPath,
        replaceCount,
        lineNumber,
        oldText: oldText.length > 200 ? oldText.substring(0, 200) + '...' : oldText,
        newText: newText.length > 200 ? newText.substring(0, 200) + '...' : newText,
        message: `将替换 ${replaceCount} 处匹配（第 ${lineNumber} 行开始）`,
      };
    }

    // 创建备份
    if (backup !== false) {
      const backupPath = `${resolvedPath}.backup-${Date.now()}`;
      await fs.copyFile(resolvedPath, backupPath);
      aiLogger.info(`Created backup: ${backupPath}`);
    }

    // 写入新内容
    const newContent = beforeContent + newSearchContent + afterContent;
    await fs.writeFile(resolvedPath, newContent, { encoding: fileEncoding as BufferEncoding });

    aiLogger.info(`Edited file: ${resolvedPath}, replaced ${replaceCount} occurrence(s)`);

    return {
      success: true,
      action: 'edit',
      filePath: resolvedPath,
      file: toFileRefText({ absolutePath: resolvedPath, kind: 'TEXT' }),
      replaceCount,
      lineNumber,
      message: `成功替换 ${replaceCount} 处匹配`,
    };
  },
};

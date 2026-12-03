import * as z from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import { globby } from 'globby';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { toFileRefText } from '../utils/fileRef';
import { assertSafeGlobPattern } from './patternGuard';
import { globCandidateCap } from './candidateCap';
import { tryNativeGlob } from './nativeRunner';

export { globCandidateCap };

/**
 * Glob 工具参数 Schema
 */
export const globSchema = z.object({
  pattern: z.string().describe('Glob 模式，如 **/*.ts 或 src/**/*.js'),
  cwd: z.string().describe('搜索的根目录，默认为当前工作目录').optional(),
  ignore: z.array(z.string()).describe('要忽略的 glob 模式列表').optional(),
  absolute: z.boolean().describe('是否返回绝对路径，默认 true').optional(),
  nodir: z.boolean().describe('是否排除目录，只返回文件，默认 true').optional(),
  dot: z.boolean().describe('是否匹配以点开头的文件，默认 false').optional(),
  follow: z.boolean().describe('是否跟随符号链接，默认 false').optional(),
  maxDepth: z.number().describe('最大搜索深度').optional(),
  limit: z.number().default(1000).describe('最大返回结果数量，默认 1000'),
  sortBy: z.string().describe('排序方式：mtime（修改时间）、name（文件名），默认 mtime').optional(),
});

/**
 * Glob 工具参数类型
 */
export type GlobToolParams = z.infer<typeof globSchema>;

/**
 * 文件信息接口
 */
interface FileInfo {
  path: string;
  mtime: Date;
  size: number;
  isDirectory: boolean;
}

/** 单次 stat 并发批大小（防句柄风暴，保持 IO 吞吐） */
const STAT_BATCH_SIZE = 32;

/**
 * OpenClaw Glob 工具
 * 文件模式匹配搜索工具
 */
export const openclawGlobTool: AnyAgentTool<GlobToolParams> = {
  name: 'openclawGlob',
  description: `OpenClaw Glob：文件模式匹配搜索工具。

## 功能
- 使用 glob 模式快速搜索文件
- 支持多种匹配模式和忽略规则
- 支持按修改时间或文件名排序
- 支持限制搜索深度和结果数量

## 常用模式
- **/*.ts - 搜索所有 TypeScript 文件
- src/**/*.js - 搜索 src 目录下的所有 JS 文件
- *.json - 搜索根目录下的 JSON 文件
- **/test/** - 搜索 test 目录下的所有文件

## 使用场景
- 查找特定类型的文件
- 快速定位代码文件
- 批量处理文件`,
  parameters: globSchema,
  execute: async (params: GlobToolParams) => {
    const {
      pattern,
      cwd,
      ignore,
      absolute,
      nodir,
      dot,
      follow,
      maxDepth,
      limit,
      sortBy,
    } = params;

    // 解析工作目录
    const workingDir = cwd ? resolvePath(cwd) : process.cwd();

    aiLogger.info(`Glob search: pattern="${pattern}", cwd="${workingDir}"`);

    try {
      // 校验模式复杂度，避免异常模式触发匹配器回溯放大
      assertSafeGlobPattern(pattern);
      for (const item of ignore ?? []) {
        assertSafeGlobPattern(item);
      }

      // info 原生优先：不适用（extglob/开关关闭/失败）时回退 globby
      const nativeResult = await tryNativeGlob(params, workingDir);
      if (nativeResult) {
        return nativeResult;
      }

      // 执行 glob 搜索
      const matches = await globby(pattern, {
        cwd: workingDir,
        ignore: ignore,
        absolute: absolute !== false,
        onlyFiles: nodir !== false,
        dot: dot === true,
        followSymbolicLinks: follow === true,
        deep: maxDepth,
        gitignore: true,
      });

      // 候选硬上限截断（超限时先截候选再 stat/排序；total 仍报全量匹配数）
      const candidateCap = globCandidateCap(limit);
      const candidates =
        matches.length > candidateCap ? matches.slice(0, candidateCap) : matches;

      // 获取文件信息：分批并发 stat（替代全量串行 await）
      const fileInfos: FileInfo[] = [];
      for (let i = 0; i < candidates.length; i += STAT_BATCH_SIZE) {
        const batch = candidates.slice(i, i + STAT_BATCH_SIZE);
        const stats = await Promise.all(
          batch.map((filePath) => fs.stat(filePath).catch(() => null)),
        );
        batch.forEach((filePath, index) => {
          const stat = stats[index];
          if (stat) {
            fileInfos.push({
              path: filePath,
              mtime: stat.mtime,
              size: stat.size,
              isDirectory: stat.isDirectory(),
            });
          }
        });
      }

      // 排序
      if (sortBy === 'name') {
        fileInfos.sort((a, b) => a.path.localeCompare(b.path));
      } else {
        // 默认按修改时间排序（最新的在前）
        fileInfos.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());
      }

      // 限制结果数量
      const limitedResults = fileInfos.slice(0, limit);

      // 格式化输出
      const results = limitedResults.map((info) => ({
        path: info.path,
        relativePath: path.relative(workingDir, info.path),
        mtime: info.mtime.toISOString(),
        size: info.size,
        isDirectory: info.isDirectory,
        file: toFileRefText({
          absolutePath: info.path,
          kind: info.isDirectory ? 'DIRECTORY' : 'TEXT',
        }),
      }));

      aiLogger.info(
        `Glob found ${matches.length} matches, returning ${results.length} results`,
      );

      return {
        success: true,
        pattern,
        cwd: workingDir,
        total: matches.length,
        returned: results.length,
        truncated: matches.length > limit,
        results,
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Glob search failed: ${errorMsg}`);

      return {
        success: false,
        error: errorMsg,
        pattern,
        cwd: workingDir,
      };
    }
  },
};

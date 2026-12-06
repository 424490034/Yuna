import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { assertSafeGlobPattern } from './patternGuard';
import { globCandidateCap } from './candidateCap';
import { tryNativeGlob } from './nativeRunner';

export { globCandidateCap };

/**
 * Glob 工具参数 Schema。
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
  limit: z.number().default(1000).describe('最多返回的结果数，默认 1000'),
  sortBy: z.string().describe('排序方式（mtime 修改时间、name 文件名），默认 mtime').optional(),
});

/**
 * Glob 工具参数类型。
 */
export type GlobToolParams = z.infer<typeof globSchema>;

/**
 * OpenClaw Glob 工具。
 * 文件匹配由 Rust native 完成，ignore 与 maxDepth 在适配层后置过滤。
 */
export const openclawGlobTool: AnyAgentTool<GlobToolParams> = {
  name: 'openclawGlob',
  description: `OpenClaw Glob：文件模式匹配搜索工具。

## 能力
- 使用 glob 模式搜索文件和目录
- 支持多个匹配模式和忽略规则
- 支持按修改时间或文件名排序
- 支持搜索深度和结果数量限制

## 常用模式
- **/*.ts：搜索任意层级的 TypeScript 文件
- src/**/*.js：搜索 src 目录下任意层级的 JavaScript 文件
- *.json：搜索当前目录下的 JSON 文件
- **/test/**：搜索 test 目录下的所有文件

## 使用场景
- 查找特定类型的文件
- 快速定位文件
- 了解目录文件结构`,
  parameters: globSchema,
  execute: async (params: GlobToolParams) => {
    const workingDir = params.cwd ? resolvePath(params.cwd) : process.cwd();
    aiLogger.info(`Glob search: pattern="${params.pattern}", cwd="${workingDir}"`);
    try {
      assertSafeGlobPattern(params.pattern);
      for (const item of params.ignore ?? []) {
        assertSafeGlobPattern(item);
      }
      return await tryNativeGlob(params, workingDir);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Glob search failed: ${errorMsg}`);
      return {
        success: false,
        error: errorMsg,
        pattern: params.pattern,
        cwd: workingDir,
      };
    }
  },
};

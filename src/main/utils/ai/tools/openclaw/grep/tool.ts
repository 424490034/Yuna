import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { tryNativeGrep } from './nativeRunner';

/**
 * 输出模式列表。
 */
const OUTPUT_MODES = ['content', 'files_with_matches', 'count'] as const;

/**
 * Grep 工具参数 Schema。
 */
export const grepSchema = z.object({
  pattern: z.string().describe('要搜索的正则表达式模式'),
  path: z.string().describe('搜索路径，默认为当前工作目录').optional(),
  glob: z.string().describe('文件 glob 模式过滤，如 *.ts 或 **/*.js').optional(),
  type: z.string().describe('文件类型过滤，如 js、ts、py 等').optional(),
  outputMode: z
    .enum(OUTPUT_MODES)
    .default('content')
    .describe('输出模式：content 返回内容、files_with_matches 返回文件路径、count 返回数量'),
  ignoreCase: z.boolean().describe('是否忽略大小写，默认 false').optional(),
  multiline: z.boolean().describe('是否启用多行模式，默认 false').optional(),
  context: z.number().describe('显示匹配行前后上下文行数').optional(),
  beforeContext: z.number().describe('显示匹配行之前的行数').optional(),
  afterContext: z.number().describe('显示匹配行之后的行数').optional(),
  countOnly: z.boolean().describe('是否只显示匹配数量，默认 false').optional(),
  filesWithMatches: z.boolean().describe('是否只显示包含匹配的文件，默认 false').optional(),
  lineNumbers: z.boolean().describe('是否显示行号，默认 true').optional(),
  maxCount: z.number().describe('每个文件最多显示的匹配数').optional(),
  headLimit: z.number().default(100).describe('最多返回的结果条数，默认 100'),
  exclude: z.array(z.string()).describe('排除的 glob 模式列表').optional(),
});

/**
 * Grep 工具参数类型。
 */
export type GrepToolParams = z.infer<typeof grepSchema>;

/**
 * OpenClaw Grep 工具。
 * 文件搜索由 Rust native 完成，结果直接映射为兼容结构。
 */
export const openclawGrepTool: AnyAgentTool<GrepToolParams> = {
  name: 'openclawGrep',
  description: `OpenClaw Grep：文件内容搜索工具。

## 能力
- 使用正则表达式搜索文件内容
- 支持多种输出模式，包括内容、文件列表和数量
- 支持上下文行、大小写控制和大文件保护
- 支持文件类型和 glob 模式过滤

## 使用场景
- 在大量代码中查找特定字符串
- 查找包含特定模式的文件
- 统计命中某个模式的出现次数

## 输出模式
- content：显示匹配的内容行
- files_with_matches：只显示包含匹配的文件路径
- count：显示每个文件的匹配数量`,
  parameters: grepSchema,
  execute: async (params: GrepToolParams) => {
    const workingPath = params.path ? resolvePath(params.path) : process.cwd();
    aiLogger.info(`Grep search: pattern="${params.pattern}", path="${workingPath}"`);
    try {
      return await tryNativeGrep(params, workingPath);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Grep search failed: ${errorMsg}`);
      return {
        success: false,
        error: errorMsg,
        pattern: params.pattern,
        path: workingPath,
      };
    }
  },
};

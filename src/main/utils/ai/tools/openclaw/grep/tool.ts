import * as z from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { toFileRefText } from '../utils/fileRef';
import { createGitignoreCascade, fsGitignoreIo } from '../../../../gitignoreCascadeCore';
import { tryNativeGrep } from './nativeRunner';

/**
 * 输出模式列表
 */
const OUTPUT_MODES = ['content', 'files_with_matches', 'count'] as const;

/**
 * Grep 工具参数 Schema
 */
export const grepSchema = z.object({
  pattern: z.string().describe('要搜索的正则表达式模式'),
  path: z.string().describe('搜索路径，默认为当前工作目录').optional(),
  glob: z.string().describe('文件 glob 模式过滤，如 *.ts 或 **/*.js').optional(),
  type: z.string().describe('文件类型过滤，如 js、ts、py 等').optional(),
  outputMode: z
    .enum(OUTPUT_MODES)
    .default('content')
    .describe('输出模式：content（显示内容）、files_with_matches（仅文件路径）、count（计数）'),
  ignoreCase: z.boolean().describe('是否忽略大小写，默认 false').optional(),
  multiline: z.boolean().describe('是否启用多行模式，默认 false').optional(),
  context: z.number().describe('显示匹配行前后的上下文行数').optional(),
  beforeContext: z.number().describe('显示匹配行之前的行数').optional(),
  afterContext: z.number().describe('显示匹配行之后的行数').optional(),
  invertMatch: z.boolean().describe('是否反转匹配（显示不匹配的行），默认 false').optional(),
  countOnly: z.boolean().describe('是否只显示匹配计数，默认 false').optional(),
  filesWithMatches: z.boolean().describe('是否只显示包含匹配的文件名，默认 false').optional(),
  lineNumbers: z.boolean().describe('是否显示行号，默认 true').optional(),
  maxCount: z.number().describe('每个文件最多显示的匹配数').optional(),
  headLimit: z.number().default(100).describe('最大输出行数限制，默认 100'),
  exclude: z.array(z.string()).describe('排除的 glob 模式列表').optional(),
  maxFileSize: z.number().default(10 * 1024 * 1024).describe('最大文件大小限制（字节），默认 10MB'),
});

/**
 * Grep 工具参数类型
 */
export type GrepToolParams = z.infer<typeof grepSchema>;

/**
 * 匹配结果接口
 */
interface MatchResult {
  file: string;
  line: number;
  content: string;
  matchStart: number;
  matchEnd: number;
}

/**
 * 文件匹配结果接口
 */
interface FileMatchResult {
  file: string;
  matches: MatchResult[];
  count: number;
  /** 文件行数组（仅请求上下文行时保留，供 context 构建取前后行原文） */
  lines: string[] | null;
}

/**
 * 根据文件类型获取 glob 模式
 * @param fileType 文件类型
 * @returns glob 模式数组
 */
function getGlobPatternsForType(fileType: string): string[] {
  const typeMap: Record<string, string[]> = {
    js: ['*.js', '*.jsx', '*.mjs', '*.cjs'],
    ts: ['*.ts', '*.tsx', '*.mts', '*.cts'],
    py: ['*.py'],
    java: ['*.java'],
    go: ['*.go'],
    rs: ['*.rs'],
    c: ['*.c', '*.h'],
    cpp: ['*.cpp', '*.hpp', '*.cc', '*.cxx'],
    cs: ['*.cs'],
    rb: ['*.rb'],
    php: ['*.php'],
    swift: ['*.swift'],
    kt: ['*.kt', '*.kts'],
    scala: ['*.scala'],
    json: ['*.json'],
    yaml: ['*.yaml', '*.yml'],
    xml: ['*.xml'],
    html: ['*.html', '*.htm'],
    css: ['*.css', '*.scss', '*.sass', '*.less'],
    md: ['*.md', '*.markdown'],
    sh: ['*.sh', '*.bash', '*.zsh'],
    sql: ['*.sql'],
  };

  return typeMap[fileType.toLowerCase()] || [`*.${fileType}`];
}

/**
 * 检查文件是否匹配 glob 模式
 * @param filePath 文件路径
 * @param patterns glob 模式数组
 * @returns 是否匹配
 */
function matchesGlob(filePath: string, patterns: string[]): boolean {
  const fileName = path.basename(filePath);
  return patterns.some((pattern) => {
    // 简单的 glob 匹配逻辑
    const regex = new RegExp(
      '^' +
        pattern
          .replace(/\./g, '\\.')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.') +
        '$',
    );
    return regex.test(fileName);
  });
}

/**
 * OpenClaw Grep 工具
 * 文件内容搜索工具，支持正则表达式
 */
export const openclawGrepTool: AnyAgentTool<GrepToolParams> = {
  name: 'openclawGrep',
  description: `OpenClaw Grep：文件内容搜索工具。

## 功能
- 使用正则表达式搜索文件内容
- 支持多种输出模式（内容、文件列表、计数）
- 支持上下文行显示
- 支持大小写敏感/忽略
- 支持文件类型和 glob 模式过滤

## 使用场景
- 在代码库中搜索特定函数或变量
- 查找包含特定模式的文件
- 统计代码中某个模式的出现次数

## 输出模式
- content: 显示匹配的行内容
- files_with_matches: 只显示包含匹配的文件路径
- count: 显示每个文件的匹配计数`,
  parameters: grepSchema,
  execute: async (params: GrepToolParams) => {
    const {
      pattern,
      path: searchPath,
      glob,
      type,
      outputMode,
      ignoreCase,
      multiline,
      context,
      beforeContext,
      afterContext,
      invertMatch,
      countOnly,
      filesWithMatches,
      lineNumbers,
      maxCount,
      headLimit,
      exclude,
      maxFileSize,
    } = params;

    // 解析搜索路径
    const workingPath = searchPath ? resolvePath(searchPath) : process.cwd();

    aiLogger.info(
      `Grep search: pattern="${pattern}", path="${workingPath}"`,
    );

    try {
      // info 原生优先：invertMatch/开关关闭/失败时回退旧递归实现
      const nativeResult = await tryNativeGrep(params, workingPath);
      if (nativeResult) {
        return nativeResult;
      }

      // 构建正则表达式
      const flags: string[] = [];
      if (ignoreCase) {
        flags.push('i');
      }
      if (multiline) {
        flags.push('m');
      }
      const regex = new RegExp(pattern, flags.join(''));

      // 确定 glob 模式
      let globPatterns: string[] = [];
      if (glob) {
        globPatterns = [glob];
      } else if (type) {
        globPatterns = getGlobPatternsForType(type);
      }

      // info 每次搜索新建级联（.gitignore 变更即时生效；搜索本身 IO 摊薄读取成本）
      const gitignore = createGitignoreCascade(workingPath, fsGitignoreIo);

      // 获取所有文件
      const files: string[] = [];
      const collectFiles = async (dir: string, relDir: string): Promise<void> => {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const rel = relDir ? `${relDir}/${entry.name}` : entry.name;

          // 跳过排除的模式
          if (exclude && exclude.some((ex) => entry.name.includes(ex))) {
            continue;
          }

          if (entry.isDirectory()) {
            // 跳过常见的忽略目录
            if (
              ['node_modules', '.git', 'dist', 'build', '.next'].includes(
                entry.name,
              )
            ) {
              continue;
            }
            // info .gitignore 级联：目录被忽略整棵短路
            if (await gitignore.isIgnored(rel, true)) {
              continue;
            }
            await collectFiles(fullPath, rel);
          } else if (entry.isFile()) {
            // info .gitignore 级联：文件被忽略不进入候选
            if (await gitignore.isIgnored(rel, false)) {
              continue;
            }
            // 检查文件是否匹配 glob 模式
            if (globPatterns.length > 0) {
              if (!matchesGlob(fullPath, globPatterns)) {
                continue;
              }
            }
            files.push(fullPath);
          }
        }
      };

      await collectFiles(workingPath, '');

      // 搜索文件内容
      const results: FileMatchResult[] = [];
      let totalOutputLines = 0;

      // info 上下文行需求前置：仅请求 context/before/after 时才在结果上保留整文件行数组
      const contextBefore = beforeContext ?? context ?? 0;
      const contextAfter = afterContext ?? context ?? 0;
      const keepFileLines = contextBefore > 0 || contextAfter > 0;

      for (const file of files) {
        // 检查文件大小
        try {
          const stats = await fs.stat(file);
          if (stats.size > maxFileSize) {
            continue;
          }
        } catch {
          continue;
        }

        // 读取文件内容
        let content: string;
        try {
          content = await fs.readFile(file, 'utf-8');
        } catch {
          continue;
        }

        const lines = content.split('\n');
        const matches: MatchResult[] = [];

        // 搜索每一行
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const match = regex.exec(line);

          if (invertMatch ? !match : match) {
            matches.push({
              file,
              line: i + 1,
              content: line,
              matchStart: match ? match.index : 0,
              matchEnd: match ? match.index + match[0].length : 0,
            });

            // 检查最大匹配数限制
            if (maxCount && matches.length >= maxCount) {
              break;
            }
          }
        }

        if (matches.length > 0) {
          results.push({
            file,
            matches,
            count: matches.length,
            lines: keepFileLines ? lines : null,
          });

          // 检查输出行数限制
          totalOutputLines += matches.length;
          if (totalOutputLines >= headLimit) {
            break;
          }
        }
      }

      // 根据输出模式格式化结果
      if (outputMode === 'files_with_matches' || filesWithMatches) {
        return {
          success: true,
          pattern,
          path: workingPath,
          outputMode: 'files_with_matches',
          total: results.length,
          files: results.map((r) => ({
            path: r.file,
            relativePath: path.relative(workingPath, r.file),
            count: r.count,
            file: toFileRefText({ absolutePath: r.file, kind: 'TEXT' }),
          })),
        };
      }

      if (outputMode === 'count' || countOnly) {
        return {
          success: true,
          pattern,
          path: workingPath,
          outputMode: 'count',
          total: results.reduce((sum, r) => sum + r.count, 0),
          files: results.map((r) => ({
            path: r.file,
            relativePath: path.relative(workingPath, r.file),
            count: r.count,
          })),
        };
      }

      // content 模式
      const contentResults: Array<{
        file: string;
        line: number;
        content: string;
        context?: Array<{ line: number; content: string }>;
      }> = [];

      for (const fileResult of results) {
        // info 上下文取整文件行数组（search 阶段按需保留；非上下文请求时为空数组）
        const fileLines = fileResult.lines ?? [];
        for (const match of fileResult.matches) {
          // 添加上下文
          const contextLines: Array<{ line: number; content: string }> = [];
          if (contextBefore > 0 || contextAfter > 0) {
            const baseLine = match.line;

            for (let i = 1; i <= contextBefore; i++) {
              const ctxLine = baseLine - i;
              if (ctxLine >= 1) {
                contextLines.unshift({
                  line: ctxLine,
                  content: fileLines[ctxLine - 1] ?? '',
                });
              }
            }

            for (let i = 1; i <= contextAfter; i++) {
              const ctxLine = baseLine + i;
              if (ctxLine <= fileLines.length) {
                contextLines.push({
                  line: ctxLine,
                  content: fileLines[ctxLine - 1] ?? '',
                });
              }
            }
          }

          contentResults.push({
            file: fileResult.file,
            line: match.line,
            content: match.content,
            context: contextLines.length > 0 ? contextLines : undefined,
          });

          if (contentResults.length >= headLimit) {
            break;
          }
        }
      }

      return {
        success: true,
        pattern,
        path: workingPath,
        outputMode: 'content',
        total: results.reduce((sum, r) => sum + r.count, 0),
        returned: contentResults.length,
        truncated: contentResults.length >= headLimit,
        showLineNumbers: lineNumbers !== false,
        results: contentResults.map((r) => ({
          file: r.file,
          relativePath: path.relative(workingPath, r.file),
          line: r.line,
          content: r.content,
          context: r.context,
          fileRef: toFileRefText({ absolutePath: r.file, kind: 'TEXT' }),
        })),
      };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Grep search failed: ${errorMsg}`);

      return {
        success: false,
        error: errorMsg,
        pattern,
        path: workingPath,
      };
    }
  },
};

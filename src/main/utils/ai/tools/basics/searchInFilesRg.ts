import * as z from 'zod';
import { spawn } from 'child_process';
import * as readline from 'readline';
import path from 'node:path';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
// info D5: 添加 outputSchema + toModelOutput，对齐 cherry-studio 范式
// info 搜索结果可能含文件内容片段，toModelOutput 控制模型视图
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { assertToolFilePathAllowed } from '../_shared/policyBridge';
import { toolError, toolOk } from '../_shared/toolResult';

/**
 * Ripgrep 匹配范围类型
 */
type RipgrepMatchRange = {
  /** 起始位置 */
  start: number;
  /** 结束位置 */
  end: number;
};

/**
 * Ripgrep 子匹配类型
 */
type RipgrepSubmatch = {
  /** 匹配范围 */
  match: RipgrepMatchRange;
};

/**
 * Ripgrep 匹配数据类型
 */
type RipgrepMatchData = {
  /** 文件路径 */
  path: { text: string };
  /** 行号 */
  line_number: number;
  /** 行内容 */
  lines: { text: string };
  /** 子匹配列表 */
  submatches: RipgrepSubmatch[];
};

/**
 * Ripgrep JSON 匹配事件类型
 */
type RipgrepJsonMatchEvent = {
  /** 事件类型 */
  type: 'match';
  /** 匹配数据 */
  data: RipgrepMatchData;
};

/**
 * Ripgrep JSON 其他事件类型
 */
type RipgrepJsonOtherEvent = {
  /** 事件类型 */
  type: string;
  /** 事件数据 */
  data?: unknown;
};

/**
 * 搜索匹配项类型
 */
type SearchMatchItem = {
  /** 文件路径 */
  filePath: string;
  /** 行号 */
  line: number;
  /** 预览内容 */
  preview: string;
  /** 匹配范围列表 */
  ranges: RipgrepMatchRange[];
};

/**
 * 搜索结果类型
 */
type SearchResult = {
  /** 总匹配数 */
  total: number;
  /** 匹配项列表 */
  results: SearchMatchItem[];
  /** 是否被截断 */
  truncated: boolean;
};

/**
 * searchInFilesRg 工具的参数类型定义
 */
type SearchInFilesRgParams = {
  /** 要搜索的目录绝对路径 */
  directory: string;
  /** 要搜索的内容（文本或正则表达式） */
  query: string;
  /** 是否按正则表达式搜索 */
  isRegex?: boolean;
  /** 是否区分大小写 */
  matchCase?: boolean;
  /** 是否全词匹配 */
  wholeWord?: boolean;
  /** 包含规则（glob） */
  include?: string[];
  /** 排除规则（glob） */
  exclude?: string[];
  /** 是否包含隐藏文件 */
  includeHidden?: boolean;
  /** 是否遵循 .gitignore/.ignore */
  respectGitIgnore?: boolean;
  /** 匹配行上下文行数 */
  contextLines?: number;
  /** 最多返回的匹配条数 */
  maxResults?: number;
};

/**
 * searchInFilesRg 工具的输入参数 Schema
 */
const parameters = z.object({
  directory: z.string().describe('要搜索的目录绝对路径'),
  query: z.string().describe('要搜索的内容（文本或正则表达式）'),
  isRegex: z.boolean().describe('是否按正则表达式搜索').optional(),
  matchCase: z.boolean().describe('是否区分大小写').optional(),
  wholeWord: z.boolean().describe('是否全词匹配').optional(),
  include: z.array(z.string()).describe('包含规则（glob），例如 ["src/**/*.ts","*.md"]').optional(),
  exclude: z.array(z.string()).describe('排除规则（glob），例如 ["**/node_modules/**","dist/**"]').optional(),
  includeHidden: z.boolean().describe('是否包含隐藏文件').optional(),
  respectGitIgnore: z.boolean().describe('是否遵循 .gitignore/.ignore').optional(),
  contextLines: z.number().min(0).describe('匹配行上下文行数').optional(),
  maxResults: z.number().min(1).max(2000).describe('最多返回的匹配条数（超过会截断）').optional(),
});

// info D5: ripgrep 搜索成功输出 Schema — 宽松描述（details 含 directory/query/total/results/truncated）
const searchInFilesRgSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('搜索结果详情（含 directory/query/total/results/truncated）'),
});

// info D5: ripgrep 搜索错误输出 Schema — 路径校验/进程异常
const searchInFilesRgErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
  details: z.unknown().optional().describe('相关上下文（directory/query/exitCode 等）'),
});

// info D5: ripgrep 搜索输出 Schema — union 表达成功/失败二态
export const searchInFilesRgOutputSchema = z.union([
  searchInFilesRgSuccessSchema,
  searchInFilesRgErrorSchema,
]);

// info D5: ripgrep 搜索输出类型
export type SearchInFilesRgOutput = z.infer<typeof searchInFilesRgOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isSearchInFilesRgError(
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
// info 错误降级文案（统一加前缀避免双重前缀），成功透传 details 让模型看到结构化搜索结果
function searchInFilesRgModelOutput(output: unknown): ToolModelOutput {
  if (isSearchInFilesRgError(output)) {
    return { type: 'text', value: `文件搜索失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/**
 * 将相对路径转换为绝对路径
 * @param directory - 基准目录
 * @param p - 路径
 * @returns 绝对路径
 */
function toAbsoluteFromDirectory(directory: string, p: string): string {
  if (path.isAbsolute(p)) return p;
  return path.join(directory, p);
}

/**
 * 安全解析 JSON
 * @param line - JSON 字符串
 * @returns 解析结果或 null
 */
function safeJsonParse(line: string): unknown | null {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    return null;
  }
}

/**
 * 判断是否为匹配事件
 * @param value - 待判断值
 * @returns 是否为匹配事件
 */
function isMatchEvent(value: unknown): value is RipgrepJsonMatchEvent {
  if (!value || typeof value !== 'object') return false;
  const v = value as { type?: unknown; data?: unknown };
  if (v.type !== 'match') return false;
  if (!v.data || typeof v.data !== 'object') return false;
  return true;
}

/**
 * 获取 Ripgrep 可执行文件路径
 * @returns Ripgrep 路径
 */
async function getRipgrepPath(): Promise<string> {
  try {
    const mod = (await import('@vscode/ripgrep')) as unknown as {
      rgPath?: unknown;
    };
    if (typeof mod.rgPath === 'string' && mod.rgPath.length > 0) {
      return mod.rgPath;
    }
  } catch {
    return 'rg';
  }
  return 'rg';
}

/**
 * 构建 Ripgrep 命令参数
 * @param input - 搜索参数
 * @returns 命令参数数组
 */
function buildRgArgs(input: SearchInFilesRgParams): string[] {
  const args: string[] = [];

  args.push('--json');
  args.push('--with-filename');
  args.push('--line-number');
  args.push('--no-messages');

  if (!input.matchCase) {
    args.push('--ignore-case');
  }

  if (input.wholeWord) {
    args.push('--word-regexp');
  }

  if (!input.isRegex) {
    args.push('--fixed-strings');
  }

  if (input.includeHidden) {
    args.push('--hidden');
  }

  if (!input.respectGitIgnore) {
    args.push('--no-ignore');
    args.push('--no-ignore-parent');
    args.push('--no-ignore-vcs');
  }

  if ((input.contextLines ?? 0) > 0) {
    args.push('--context');
    args.push(String(input.contextLines));
  }

  if (Array.isArray(input.include) && input.include.length > 0) {
    for (const pattern of input.include) {
      args.push('--glob');
      args.push(pattern);
    }
  }

  if (Array.isArray(input.exclude) && input.exclude.length > 0) {
    for (const pattern of input.exclude) {
      args.push('--glob');
      args.push(`!${pattern}`);
    }
  }

  args.push(input.query);
  args.push(input.directory);

  return args;
}

/**
 * 等待进程退出
 * @param proc - 子进程
 * @returns 退出状态
 */
async function waitForExit(proc: ChildProcessWithoutNullStreams): Promise<{
  code: number | null;
  signal: NodeJS.Signals | null;
}> {
  return await new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve) => {
    proc.on('close', (code, signal) => resolve({ code, signal }));
  });
}

/**
 * 使用 ripgrep（VSCode 同款引擎）在目录中搜索文件内容
 * 支持正则、大小写、全词、glob include/exclude、上下文
 * 并返回结构化结果
 */
export const searchInFilesRg: AnyAgentTool<SearchInFilesRgParams> = {
  name: 'searchInFilesRg',
  description:
    '使用 ripgrep（VSCode 同款引擎）在目录中搜索文件内容，支持正则、大小写、全词、glob include/exclude、上下文，并返回结构化结果。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述，给 provider 提供结构提示
  outputSchema: searchInFilesRgOutputSchema,
  // info D5: 不启用 strict — details 形态可能因结果数量不同而变化
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => searchInFilesRgModelOutput(output),
  execute: async (params: SearchInFilesRgParams): Promise<unknown> => {
    const input = params;
    try {
      try {
        assertToolFilePathAllowed(input.directory);
      } catch (e) {
        // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
        const message = e instanceof Error ? e.message : String(e);
        return toolError({
          message,
          details: { directory: input.directory },
        });
      }

      const rg = await getRipgrepPath();
      const args = buildRgArgs({
        ...input,
        maxResults: input.maxResults ?? 200,
      });

      const proc = spawn(rg, args, {
        cwd: input.directory,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      proc.stdin.end();

      const results: SearchMatchItem[] = [];
      let truncated = false;
      let stderrText = '';

      proc.stderr.setEncoding('utf-8');
      proc.stderr.on('data', (chunk: string) => {
        stderrText += chunk;
        if (stderrText.length > 4000) {
          stderrText = stderrText.slice(-4000);
        }
      });

      const rl = readline.createInterface({
        input: proc.stdout,
        crlfDelay: Infinity,
      });

      const effectiveMaxResults = input.maxResults ?? 200;

      for await (const line of rl) {
        if (results.length >= effectiveMaxResults) {
          truncated = true;
          rl.close();
          proc.kill();
          break;
        }

        const parsed = safeJsonParse(line);
        if (!parsed) continue;

        if (isMatchEvent(parsed)) {
          const event = parsed;
          const filePath = toAbsoluteFromDirectory(
            input.directory,
            event.data.path.text,
          );
          results.push({
            filePath,
            line: event.data.line_number,
            preview: event.data.lines.text.replace(/\r?\n$/, ''),
            ranges: event.data.submatches.map((m) => m.match),
          });
          continue;
        }

        const other = parsed as RipgrepJsonOtherEvent;
        if (other.type === 'summary') {
          continue;
        }
      }

      const { code } = await waitForExit(proc);

      if (results.length === 0 && (code === 0 || code === 1)) {
        return toolOk({
          summary: '未找到匹配项',
          details: {
            directory: input.directory,
            query: input.query,
            total: 0,
            results: [],
            truncated: false,
          },
        });
      }

      if (code !== 0 && code !== 1) {
        // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀
        const errorInfo = stderrText.trim();
        return toolError({
          message: errorInfo.length > 0 ? errorInfo : '进程退出码异常',
          details: {
            directory: input.directory,
            query: input.query,
            exitCode: code,
          },
        });
      }

      const output: SearchResult = {
        total: results.length,
        results,
        truncated,
      };
      return toolOk({
        summary: truncated ? '搜索完成（已截断）' : '搜索完成',
        details: { directory: input.directory, query: input.query, ...output },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

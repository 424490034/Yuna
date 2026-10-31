import * as z from 'zod';
import * as fs from 'fs/promises';
import * as pathMod from 'path';
// info 搜索结果可能含文件内容片段，toModelOutput 控制模型视图
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { toolError, toolOk } from '../_shared/toolResult';
import {
  createGitignoreCascade,
  fsGitignoreIo,
  type GitignoreCascade,
} from '../../../gitignoreCascadeCore';

/**
 * searchInFiles 工具的参数类型定义
 */
type SearchInFilesParams = {
  /** 要搜索的目录绝对路径 */
  directory: string;
  /** 要搜索的文本内容 */
  query: string;
  /** 限制搜索的文件扩展名列表 */
  extensions?: string[];
  /** 要排除的目录或文件名 */
  exclude?: string[];
};

/**
 * searchInFiles 工具的输入参数 Schema
 */
const parameters = z.object({
  directory: z.string().describe('要搜索的目录绝对路径'),
  query: z.string().describe('要搜索的文本内容'),
  extensions: z.array(z.string()).describe('限制搜索的文件扩展名列表，例如 [".ts", ".tsx"]。如果不指定，则搜索所有文本文件').optional(),
  exclude: z.array(z.string()).describe('要排除的目录或文件名').optional(),
});

// info D5: 文件搜索成功输出 Schema — 宽松描述（details 含 directory/query/total/results/truncated）
const searchInFilesSuccessSchema = z.object({
  status: z.literal('ok'),
  summary: z.string().optional().describe('结果摘要'),
  text: z.string().describe('序列化后的完整输出文本'),
  truncated: z.boolean().describe('是否被截断'),
  originalLength: z.number().describe('原始长度'),
  details: z.unknown().describe('搜索结果详情（含 directory/query/total/results/truncated）'),
});

// info D5: 文件搜索错误输出 Schema — 路径校验/IO 异常
const searchInFilesErrorSchema = z.object({
  status: z.literal('error'),
  message: z.string().describe('失败原因（原始错误，不含前缀）'),
  text: z.string().describe('序列化后的错误文本'),
});

// info D5: 文件搜索输出 Schema — union 表达成功/失败二态
export const searchInFilesOutputSchema = z.union([
  searchInFilesSuccessSchema,
  searchInFilesErrorSchema,
]);

// info D5: 文件搜索输出类型
export type SearchInFilesOutput = z.infer<typeof searchInFilesOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isSearchInFilesError(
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
function searchInFilesModelOutput(output: unknown): ToolModelOutput {
  if (isSearchInFilesError(output)) {
    return { type: 'text', value: `文件搜索失败: ${output.message}` };
  }
  const success = output as { details: unknown };
  return { type: 'json', value: success.details };
}

/** 递归搜索上下文（对象入参，避免位置参数膨胀） */
interface SearchWalkContext {
  /** .gitignore 级联判定器 */
  gitignore: GitignoreCascade;
  /** 搜索文本 */
  query: string;
  /** 文件扩展名限制（缺省全部） */
  extensions?: string[];
  /** 排除目录/文件名 */
  exclude: string[];
  /** 命中结果收集 */
  results: string[];
}

/**
 * 递归搜索目录中的文件内容
 * @param dir 当前目录绝对路径
 * @param relDir 相对搜索根的目录路径（正斜杠；根为 ''）
 * @param ctx 搜索上下文
 */
async function searchInDirectory(
  dir: string,
  relDir: string,
  ctx: SearchWalkContext,
): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = pathMod.join(dir, entry.name);
    const rel = relDir ? `${relDir}/${entry.name}` : entry.name;

    if (ctx.exclude.includes(entry.name)) {
      continue;
    }

    if (entry.isDirectory()) {
      // info .gitignore 级联：目录被忽略整棵短路
      if (await ctx.gitignore.isIgnored(rel, true)) {
        continue;
      }
      // info 递归进入子目录（传 fullPath；误传 dir 会在首个子目录上无限递归）
      await searchInDirectory(fullPath, rel, ctx);
    } else if (entry.isFile()) {
      // info .gitignore 级联：文件被忽略不进入候选
      if (await ctx.gitignore.isIgnored(rel, false)) {
        continue;
      }
      if (ctx.extensions && ctx.extensions.length > 0) {
        const ext = pathMod.extname(entry.name);
        if (!ctx.extensions.includes(ext)) continue;
      }

      try {
        const content = await fs.readFile(fullPath, 'utf-8');
        if (content.includes(ctx.query)) {
          const lines = content.split('\n');
          lines.forEach((line, index) => {
            if (line.includes(ctx.query)) {
              ctx.results.push(
                `${fullPath}:${index + 1}: ${line.trim().substring(0, 100)}`,
              );
            }
          });
        }
      } catch {
        // 忽略二进制文件或读取错误
      }
    }
  }
}

/**
 * 在指定目录下的所有文件中递归搜索包含特定文本的内容
 */
export const searchInFiles: AnyAgentTool<SearchInFilesParams> = {
  name: 'searchInFiles',
  description: '在指定目录下的所有文件中递归搜索包含特定文本的内容。',
  parameters,
  // info D5: 输出 schema 约束 — 宽松描述，给 provider 提供结构提示
  outputSchema: searchInFilesOutputSchema,
  // info D5: 不启用 strict — details 形态可能因结果数量不同而变化
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 details
  toModelOutput: ({ output }) => searchInFilesModelOutput(output),
  execute: async (params: SearchInFilesParams): Promise<unknown> => {
    const {
      directory,
      query,
      extensions,
      exclude = ['node_modules', '.git', 'dist', 'build', '.DS_Store'],
    } = params;
    try {
      const results: string[] = [];
      await searchInDirectory(directory, '', {
        gitignore: createGitignoreCascade(directory, fsGitignoreIo),
        query,
        ...(extensions !== undefined ? { extensions } : {}),
        exclude,
        results,
      });

      // info D5: 返回 toolOk 包装（不再返回纯字符串），让 outputSchema 能约束返回结构
      const truncated = results.length > 100;
      const visibleResults = results.slice(0, 100);
      return toolOk({
        summary: results.length === 0 ? '未找到匹配项' : '搜索完成',
        details: {
          directory,
          query,
          total: results.length,
          results: visibleResults,
          truncated,
        },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

import * as z from 'zod';
// info 引擎层抽至 nodeServer searchRgCore（agent 工具与渲染层搜索 RPC 共用同一 rg 封装）
import { DEFAULT_MAX_FILE_SIZE, runRgSearch } from '../../../nodeServer/server/ideAsync/searchRgCore';
// info 用户搜索设置：排除项/忽略文件/符号链接/编码/文件大小上限与设置面板同口径
import { readSearchSettingsFromPreferences } from '../../../nodeServer/server/ideAsync/searchSettingsCore';
import { resolveAiRetrievalScope } from '../../../aiRuntime/ide/chat/tools/aiRetrievalScopeCore';
import { toMaxFileSizeBytes } from '../../../../../shared/ide/searchSettings';
// info 搜索结果可能含文件内容片段，toModelOutput 控制模型视图
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';
import { assertToolFilePathAllowed } from '../_shared/policyBridge';
import { toolError, toolOk } from '../_shared/toolResult';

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
  /** 是否包含隐藏文件（默认包含） */
  includeHidden?: boolean;
  /** 是否遵循工作区 .gitignore/.ignore（默认遵循） */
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
  includeHidden: z.boolean().describe('是否包含隐藏文件（默认包含，glob 无需写 **/ 前缀）').optional(),
  respectGitIgnore: z.boolean().describe('仅作提示；实际是否遵循忽略文件由 IDE 搜索设置决定').optional(),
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

// info 引擎实现（rg 路径解析/参数构建/spawn/JSON 解析）已抽至 searchRgCore 共享层；
// info 本文件仅保留 agent 工具 Schema、路径策略校验与输出包装
export const searchInFilesRg: AnyAgentTool<SearchInFilesRgParams> = {
  name: 'searchInFilesRg',
  description:
    '使用 ripgrep 在目录中搜索文件内容，支持正则、大小写、全词、glob include/exclude、上下文，并返回结构化结果。排除项与忽略文件遵循 IDE 搜索设置。',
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

      // info 生效范围：开关开启继承 IDE 设置；关闭使用 oh-my-pi 宽口径默认范围
      const scope = resolveAiRetrievalScope(readSearchSettingsFromPreferences());
      const userMaxFileBytes = toMaxFileSizeBytes(scope.maxFileSizeMb);
      const maxFileSize =
        userMaxFileBytes === undefined
          ? DEFAULT_MAX_FILE_SIZE
          : Math.min(userMaxFileBytes, DEFAULT_MAX_FILE_SIZE);
      const r = await runRgSearch({
        ...input,
        respectGitIgnore: scope.respectGitIgnore,
        respectGlobalIgnore: scope.respectGlobalIgnore,
        respectParentIgnore: scope.respectParentIgnore,
        followSymlinks: scope.followSymlinks,
        smartCase: scope.smartCase,
        encoding: scope.encoding,
        maxFileSize,
        exclude: [...scope.exclude, ...(input.exclude ?? [])],
        // info 用户结果上限仅收紧工具默认上限，不放宽
        maxResults:
          scope.maxResults === null
            ? (input.maxResults ?? 200)
            : Math.min(input.maxResults ?? 200, scope.maxResults),
      });
      if (r.error) {
        return toolError({
          message: r.error,
          details: { directory: input.directory, query: input.query },
        });
      }

      const output = {
        total: r.matches.length,
        results: r.matches,
        truncated: r.truncated,
      };
      return toolOk({
        summary: r.truncated ? '搜索完成（已截断）' : '搜索完成',
        details: { directory: input.directory, query: input.query, ...output },
      });
    } catch (error) {
      // info D5: 返回原始 error（不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      const message = error instanceof Error ? error.message : String(error);
      return toolError({ message });
    }
  },
};

import * as z from 'zod';
// info WebSearch 工具定义：使用多 Provider 架构的网页搜索
import type { AnyAgentTool, ToolModelOutput } from '../../_shared/toolTypes';
import { webSearchService } from './WebSearchService';
import type { WebSearchProviderId } from '../../_shared/webSearchTypes';

// info 默认返回结果数量
const DEFAULT_COUNT = 5;

// info 最大返回结果数量
const MAX_COUNT = 20;

// info WebSearch 工具参数 Schema
export const webSearchSchema = z.object({
  query: z.string().describe('搜索查询的关键词或短语'),
  count: z
    .number()
    .min(1)
    .max(MAX_COUNT)
    .describe(`返回结果数量，默认 ${DEFAULT_COUNT}，最大 ${MAX_COUNT}`)
    .optional(),
  providerId: z
    .string()
    .describe(
      '指定搜索引擎 Provider ID（如 zhipu、tavily、bocha 等），不填则使用默认 Provider',
    )
    .optional(),
});

// info WebSearch 工具参数类型
export type WebSearchParams = z.infer<typeof webSearchSchema>;

// info D5: WebSearch 成功输出 Schema — 结构化搜索结果
const webSearchSuccessSchema = z.object({
  query: z.string().describe('原始查询关键词'),
  provider: z.string().describe('实际使用的搜索引擎 Provider ID'),
  total: z.number().describe('返回结果数量'),
  results: z
    .array(
      z.object({
        title: z.string().describe('结果标题'),
        url: z.string().describe('结果 URL'),
        snippet: z.string().describe('结果摘要'),
      }),
    )
    .describe('搜索结果列表'),
  failures: z
    .array(
      z.object({
        providerId: z.string().describe('失败源 ID'),
        message: z.string().describe('失败原因'),
      }),
    )
    .optional()
    .describe('部分源失败时的失败源详情'),
});

// info D5: WebSearch 错误输出 Schema — 基础设施失败（区别于成功但无结果）
const webSearchErrorSchema = z.object({
  query: z.string().describe('原始查询关键词'),
  error: z.string().describe('失败原因（Provider 不可用/网络错误等）'),
});

// info D5: WebSearch 输出 Schema — union 表达成功/失败二态
export const webSearchOutputSchema = z.union([
  webSearchSuccessSchema,
  webSearchErrorSchema,
]);

// info D5: WebSearch 输出类型
export type WebSearchOutput = z.infer<typeof webSearchOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isWebSearchError(
  output: unknown,
): output is { query: string; error: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'error' in output &&
    typeof (output as { error: unknown }).error === 'string'
  );
}

// info D5: 把 execute 返回值转为模型可见内容
function webSearchModelOutput(output: unknown): ToolModelOutput {
  if (isWebSearchError(output)) {
    return { type: 'text', value: `网页搜索失败: ${output.error}` };
  }
  return { type: 'json', value: output };
}

// info WebSearch 工具
export const webSearchTool: AnyAgentTool<WebSearchParams> = {
  name: 'webSearch',
  description:
    '使用互联网搜索引擎获取外部信息。返回结构化结果，包含标题、URL和摘要。' +
    '主要用途：1. 搜索错误代码或报错信息；2. 查询库或框架的最新文档；3. 技术调研。' +
    '支持多种搜索引擎 Provider（智谱、Tavily、Bocha 等），自动选择最优引擎。',
  parameters: webSearchSchema,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: webSearchOutputSchema,
  // info D5: 启用 provider 级 constrained decoding（provider 不支持时由 AI SDK 兜底）
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级文案、成功透传 json
  toModelOutput: ({ output }) => webSearchModelOutput(output),
  execute: async (params: WebSearchParams) => {
    const { query, count, providerId } = params;

    try {
      const response = await webSearchService.searchKeywords({
        keywords: [query],
        providerId: providerId as WebSearchProviderId | undefined,
      });

      // info 限制返回数量
      const results = response.results.slice(0, count ?? DEFAULT_COUNT);

      // info D5: 返回结构化对象（不再 JSON.stringify），由 toModelOutput 控制模型可见内容
      return {
        query,
        provider: response.providerId,
        total: results.length,
        results: results.map((r) => ({
          title: r.title,
          url: r.url,
          snippet: r.content,
        })),
        ...(response.failures && response.failures.length > 0
          ? { failures: response.failures.map((failure) => ({ ...failure })) }
          : {}),
      };
    } catch (error) {
      // info D5: 返回错误对象（原始 error，不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      return {
        query,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
};

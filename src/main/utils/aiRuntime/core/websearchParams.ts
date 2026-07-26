// info Web 搜索参数构建 — 按 provider/model 返回 provider 特定的搜索参数
// info 设计：
// info   - 输入：providerId + modelId（最小契约，不依赖完整 Model 对象）
// info   - 输出：直接合并到请求 body 的字段（如 enable_search / web_search_options）
// info   - 仅处理"通过 body 字段开启"的 provider；provider-builtin plugin 由独立路径处理
// info   - 不引入 any：使用 Record<string, unknown>

// info Web 搜索参数输入（最小契约）
export interface WebSearchParamsInput {
  // info Provider ID（如 'openai'、'hunyuan'、'dashscope'）
  providerId?: string;
  // info 模型 ID
  modelId?: string;
}

// info 判断是否为 OpenAI web search chat completion only 模型
// info 这类模型必须通过 web_search_options 字段开启搜索
function isOpenAIWebSearchChatCompletionOnlyModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  // info gpt-4o-search-preview / gpt-4o-mini-search-preview
  return lower.includes('search-preview') || lower.includes('search-preview-');
}

// info 判断是否为 OpenAI deep research 模型
function isOpenAIDeepResearchModel(modelId: string): boolean {
  const lower = modelId.toLowerCase();
  return lower.includes('deep-research');
}

// info 按 provider/model 返回 web 搜索参数
// info 返回空对象表示该 provider/model 不需要额外的 body 字段
export function getWebSearchParams(input: WebSearchParamsInput): Record<string, unknown> {
  const providerId = input.providerId?.toLowerCase();
  const modelId = input.modelId ?? '';

  // info hunyuan provider：开启增强 + 引用
  if (providerId === 'hunyuan') {
    return {
      enable_enhancement: true,
      citation: true,
      search_info: true,
    };
  }

  // info dashscope（阿里百炼）：强制搜索
  if (providerId === 'dashscope') {
    return {
      enable_search: true,
      search_options: {
        forced_search: true,
      },
    };
  }

  // info poe：通过 extra_body 开启
  if (providerId === 'poe') {
    return {
      extra_body: {
        web_search: true,
      },
    };
  }

  // info OpenAI 搜索类模型：web_search_options
  if (
    providerId === 'openai' &&
    (isOpenAIWebSearchChatCompletionOnlyModel(modelId) || isOpenAIDeepResearchModel(modelId))
  ) {
    return {
      web_search_options: {},
    };
  }

  // info 默认：无额外参数
  return {};
}

// info Web 搜索配置输入（用于 provider-builtin 插件配置）
export interface WebSearchConfig {
  // info 最大结果数（0-100）
  maxResults: number;
  // info 排除域名列表
  excludeDomains: string[];
}

// info OpenAI context size 档位
export type OpenAISearchContextSize = 'low' | 'medium' | 'high';

// info 将 maxResults (0-100) 映射到 OpenAI context size 档位
export function mapMaxResultToOpenAIContextSize(maxResults: number): OpenAISearchContextSize {
  if (maxResults <= 33) return 'low';
  if (maxResults <= 66) return 'medium';
  return 'high';
}

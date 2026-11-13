/**
 * 多源多查询扇出检索
 * 并行请求多个免密/已配置搜索源，按共识合并结果；并发与总预算由扇出核心约束
 */
import {
  DEFAULT_COUNT,
  DEFAULT_TIMEOUT_MS,
  planCandidateIds,
  type EngineConfig,
  type ProviderFailureRecord,
} from './engine';
import { GOOGLE_QUERY_SYNTAX, formatQuery } from './format';
import { parseSearchQuery, primaryLang, type StructuredQuery } from './query';
import type { ParsedSearchRequest, SearchProvider, SearchResultItem } from './providers/types';
import { wrapProviderFailure } from './providers/types';
import { BASE_URL_REQUIRED_IDS, PROVIDER_IDS, loadProvider } from './providers/registry';
import { filterExcludedDomains } from './domains';
import {
  DEFAULT_FANOUT_BUDGET,
  mergeConsensusResults,
  runFanoutTasks,
  type FanoutBudget,
  type FanoutTask,
  type RankedProviderEntries,
} from './fanoutCore';
import { SCRAPER_ENGINE_IDS, formatScraperQuery } from './searchConstraintsCore';

// 单次扇出输出
export interface SearchFanoutOutcome {
  // 有产出的源 ID（按任务顺序去重）
  providerIds: string[];
  // 合并后的结果
  results: SearchResultItem[];
  // 失败源记录
  failures: ProviderFailureRecord[];
}

// 扇出输入
export interface SearchFanoutInput {
  // 关键词列表（每个关键词独立解析与约束）
  keywords: readonly string[];
  // 显式指定源（缺省按候选链自动扇出）
  providerId?: string;
  // 单源期望结果数
  count?: number;
  // 调用方取消信号
  signal?: AbortSignal;
  // 引擎配置
  config: EngineConfig;
  // 预算覆盖
  budget?: Partial<FanoutBudget>;
  // 源加载函数（测试注入用）
  loadProviderImpl?: (id: string) => Promise<SearchProvider>;
}

// 单个关键词的结构化上下文
interface KeywordContext {
  // 原始关键词
  keyword: string;
  // 结构化查询
  parsed: StructuredQuery;
  // 完整方言回拼查询
  classicQuery: string;
}

// 单个任务结果
interface FanoutTaskValue {
  // 源 ID
  providerId: string;
  // 来源关键词
  keyword: string;
  // 结果列表
  results: SearchResultItem[];
}

// 任务元信息（失败回填用）
interface TaskMeta {
  // 源 ID
  providerId: string;
  // 来源关键词
  keyword: string;
}

// 构造关键词上下文
function buildKeywordContext(keyword: string): KeywordContext {
  const parsed = parseSearchQuery(keyword);
  return {
    keyword,
    parsed,
    classicQuery: formatQuery(parsed, GOOGLE_QUERY_SYNTAX),
  };
}

// 判断源是否可用（需要 Key 或实例地址时必须有对应配置）
function isProviderUsable(provider: SearchProvider, config: EngineConfig): boolean {
  if (provider.requiresKey && !config.keysByProvider[provider.id]) {
    return false;
  }
  if (BASE_URL_REQUIRED_IDS.has(provider.id) && !config.baseUrlByProvider?.[provider.id]) {
    return false;
  }
  return true;
}

// 构造单源请求
function buildRequest(input: {
  context: KeywordContext;
  provider: SearchProvider;
  config: EngineConfig;
  count: number;
  signal: AbortSignal;
}): ParsedSearchRequest {
  const { context, provider, config, count, signal } = input;
  const query = SCRAPER_ENGINE_IDS.has(provider.id)
    ? formatScraperQuery(context.keyword, context.parsed)
    : context.classicQuery;
  return {
    query,
    parsed: context.parsed,
    sites: context.parsed.sites,
    excludedSites: context.parsed.excludedSites,
    after: context.parsed.after,
    before: context.parsed.before,
    lang: primaryLang(context.parsed.lang),
    count,
    signal,
    timeoutMs: config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    apiKey: config.keysByProvider[provider.id],
    baseUrl: config.baseUrlByProvider?.[provider.id],
  };
}

// 执行多源多查询扇出
export async function runSearchFanout(input: SearchFanoutInput): Promise<SearchFanoutOutcome> {
  const contexts = input.keywords.map((keyword) => buildKeywordContext(keyword));
  const count = input.count ?? DEFAULT_COUNT;
  const loader = input.loadProviderImpl ?? loadProvider;
  const failures: ProviderFailureRecord[] = [];

  // 汇总全部候选源（显式源优先，否则按查询的候选链求并集）
  const candidateIds: string[] = [];
  for (const context of contexts) {
    const plan = planCandidateIds(input.providerId, input.config, context.parsed.sites);
    for (const id of plan) {
      if (!candidateIds.includes(id)) candidateIds.push(id);
    }
  }

  // 预加载并校验候选源
  const providers = new Map<string, SearchProvider>();
  for (const id of candidateIds) {
    if (!PROVIDER_IDS.has(id)) {
      if (input.providerId) failures.push({ providerId: id, message: '未知的搜索源' });
      continue;
    }
    try {
      const provider = await loader(id);
      if (!isProviderUsable(provider, input.config)) {
        if (input.providerId) failures.push({ providerId: id, message: describeUnavailable(provider, input.config) });
        continue;
      }
      providers.set(id, provider);
    } catch (error) {
      failures.push({ providerId: id, message: error instanceof Error ? error.message : String(error) });
    }
  }

  // 任务元信息表
  const taskMeta = new Map<string, TaskMeta>();
  // 扇出任务列表
  const tasks: Array<FanoutTask<FanoutTaskValue>> = [];
  for (const context of contexts) {
    const plan = planCandidateIds(input.providerId, input.config, context.parsed.sites);
    for (const id of plan) {
      const provider = providers.get(id);
      if (!provider) continue;
      const taskId = `${context.keyword}\u0000${id}`;
      taskMeta.set(taskId, { providerId: id, keyword: context.keyword });
      tasks.push({
        id: taskId,
        run: async (signal) => {
          const request = buildRequest({ context, provider, config: input.config, count, signal });
          const results = filterExcludedDomains(await provider.search(request), input.config.excludeDomains);
          // 统一回填来源关键词，供调用方按关键词应用独立约束
          return {
            providerId: id,
            keyword: context.keyword,
            results: results.map((item) => ({ ...item, sourceInput: context.keyword })),
          };
        },
      });
    }
  }

  if (tasks.length === 0) {
    return { providerIds: [], results: [], failures };
  }

  const outcome = await runFanoutTasks({
    tasks,
    budget: input.budget ?? DEFAULT_FANOUT_BUDGET,
    signal: input.signal,
  });

  // 失败任务按元信息回填源 ID
  for (const failure of outcome.failures) {
    const meta = taskMeta.get(failure.id);
    failures.push({ providerId: meta?.providerId ?? failure.id, message: failure.message });
  }
  // 硬截止未完成任务记为超时失败
  for (const taskId of outcome.stragglers) {
    const meta = taskMeta.get(taskId);
    failures.push({ providerId: meta?.providerId ?? taskId, message: '总预算耗尽未完成' });
  }

  // 按关键词归集成功结果
  const entriesByKeyword = new Map<string, Array<RankedProviderEntries<SearchResultItem>>>();
  const providerIds: string[] = [];
  for (const success of outcome.successes) {
    const value = success.value;
    if (value.results.length === 0) {
      failures.push({ providerId: value.providerId, message: '无结果' });
      continue;
    }
    if (!providerIds.includes(value.providerId)) providerIds.push(value.providerId);
    const entries = entriesByKeyword.get(value.keyword) ?? [];
    entries.push({ providerId: value.providerId, results: value.results });
    entriesByKeyword.set(value.keyword, entries);
  }

  // 各关键词内按共识合并，再按关键词顺序拼接
  const results: SearchResultItem[] = [];
  for (const context of contexts) {
    const entries = entriesByKeyword.get(context.keyword);
    if (!entries || entries.length === 0) continue;
    results.push(...mergeConsensusResults(entries, count));
  }

  return { providerIds, results, failures };
}

// 描述源不可用原因（显式指定时透传）
function describeUnavailable(provider: SearchProvider, config: EngineConfig): string {
  if (provider.requiresKey && !config.keysByProvider[provider.id]) {
    return '未配置 API Key';
  }
  if (BASE_URL_REQUIRED_IDS.has(provider.id) && !config.baseUrlByProvider?.[provider.id]) {
    return '未配置实例地址';
  }
  return '源不可用';
}

// 导出错误包装供调用方复用
export { wrapProviderFailure };

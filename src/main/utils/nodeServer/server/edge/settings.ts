import type { LogicFuncProps } from '../../router';
import { EdgeElectronSettingsStore } from '../../store/edge/settings';
import { setEdgeNetworkConfigProvider } from '../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire';
import {
  EDGE_ELECTRON_DEFAULT_HOME_URL,
  EDGE_ELECTRON_DEFAULT_SETTINGS,
  EDGE_ELECTRON_DEFAULT_SUGGESTION_LIMIT,
  EdgeElectronSettingsDTO,
  EdgeElectronSettingsQueryRequest,
  EdgeElectronSettingsResetRequest,
  EdgeElectronSettingsUpdateRequest,
  EdgeSearchProvider,
  EdgeSearchSuggestRequest,
  EdgeSearchSuggestResponse,
} from '../../types/edge/settings';
import { aiLogger } from '../../../logger';

// info 域名列表最大条目数
const MAX_DOMAIN_ENTRIES = 100;

// info 域名最大长度
const MAX_DOMAIN_LENGTH = 253;

// info 设置建议数量下限
const MIN_SUGGESTION_LIMIT = 1;

// info 设置建议数量上限
const MAX_SUGGESTION_LIMIT = 8;

// info Bing搜索建议接口
const BING_SUGGESTION_URL = 'https://api.bing.com/osjson.aspx';

export type EdgeElectronSettingsResponse = EdgeElectronSettingsDTO;
export type EdgeSearchSuggestServerResponse = EdgeSearchSuggestResponse;

// info 设置查询入参
type EdgeElectronSettingsQueryProps = LogicFuncProps<
  EdgeElectronSettingsResponse,
  EdgeElectronSettingsQueryRequest
>;

// info 设置更新入参
export type EdgeElectronSettingsUpdateProps = LogicFuncProps<
  EdgeElectronSettingsResponse,
  EdgeElectronSettingsUpdateRequest
>;

// info 设置重置入参
export type EdgeElectronSettingsResetProps = LogicFuncProps<
  EdgeElectronSettingsResponse,
  EdgeElectronSettingsResetRequest
>;

// info 搜索建议入参
type EdgeSearchSuggestProps = LogicFuncProps<
  EdgeSearchSuggestServerResponse,
  EdgeSearchSuggestRequest
>;

// info 限制建议展示数量
const clampSuggestionLimit = (limit?: number) => {
  const nextLimit = Number.isInteger(limit) ? limit as number : EDGE_ELECTRON_DEFAULT_SUGGESTION_LIMIT;

  return Math.min(Math.max(nextLimit, MIN_SUGGESTION_LIMIT), MAX_SUGGESTION_LIMIT);
};

// info 校验HTTP地址
const normalizeHomeUrl = (homeUrl?: string) => {
  const trimmedUrl = homeUrl?.trim();

  if (!trimmedUrl) {
    return EDGE_ELECTRON_DEFAULT_HOME_URL;
  }

  try {
    const url = new URL(trimmedUrl);

    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('仅支持HTTP或HTTPS地址');
    }

    return url.toString();
  } catch {
    throw new Error('新标签默认地址格式不正确');
  }
};

// info 校验搜索服务商
const normalizeSearchProvider = (provider?: EdgeSearchProvider) => {
  if (provider === undefined) {
    return undefined;
  }

  if (provider !== 'bing') {
    throw new Error('暂不支持该搜索服务商');
  }

  return provider;
};

// info 校验布尔值字段
const normalizeBoolean = (value: boolean | undefined, fieldName: string) => {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'boolean') {
    throw new Error(`${fieldName}必须是布尔值`);
  }

  return value;
};

// info 规范化域名列表：去协议/路径/端口，仅保留主机名（支持 *.example.com 通配），去重限量
const normalizeDomainList = (value: string[] | undefined, fieldName: string) => {
  if (value === undefined) {
    return undefined;
  }

  if (!Array.isArray(value)) {
    throw new Error(`${fieldName}必须是字符串数组`);
  }

  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new Error(`${fieldName}必须是字符串数组`);
    }
    let domain = raw.trim().toLowerCase();
    // info 剥离协议前缀与路径，保留纯主机名或通配域名
    domain = domain.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').split('/')[0];
    // info 去端口
    domain = domain.split(':')[0];
    if (!domain) {
      throw new Error(`${fieldName}存在空域名`);
    }
    if (domain.length > MAX_DOMAIN_LENGTH) {
      throw new Error(`${fieldName}域名过长: ${domain.slice(0, 20)}…`);
    }
    seen.add(domain);
    if (seen.size > MAX_DOMAIN_ENTRIES) {
      throw new Error(`${fieldName}最多 ${MAX_DOMAIN_ENTRIES} 条`);
    }
  }

  return Array.from(seen);
};

// info 把当前落盘的网络策略同步到 edgePlaywright wire（读库 → 注册 provider）
export async function applyEdgeNetworkPolicyFromStore(): Promise<void> {
  try {
    const settings = await EdgeElectronSettingsStore.queryOrCreate();
    const dto = EdgeElectronSettingsStore.toDTO(settings);
    setEdgeNetworkConfigProvider(() => ({
      allowed: dto.allowedDomains,
      denied: dto.deniedDomains,
      enabled: dto.networkFilterEnabled,
    }));
  } catch (err) {
    aiLogger.warn(
      `[edge/settings] 网络策略加载失败（保持默认放行）: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

// info 校验设置更新数据
const normalizeSettingsPatch = (
  data: Partial<EdgeElectronSettingsDTO>,
): Partial<EdgeElectronSettingsDTO> => {
  const patch: Partial<EdgeElectronSettingsDTO> = {};

  if (data.homeUrl !== undefined) {
    patch.homeUrl = normalizeHomeUrl(data.homeUrl);
  }

  patch.enableBookmarkSuggestions = normalizeBoolean(
    data.enableBookmarkSuggestions,
    '书签候选开关',
  );
  patch.enableHistorySuggestions = normalizeBoolean(
    data.enableHistorySuggestions,
    '历史候选开关',
  );
  patch.enableTabSuggestions = normalizeBoolean(
    data.enableTabSuggestions,
    '标签页候选开关',
  );
  patch.enableUrlCompletion = normalizeBoolean(
    data.enableUrlCompletion,
    '地址补全开关',
  );
  patch.enableSearchSuggestions = normalizeBoolean(
    data.enableSearchSuggestions,
    '搜索建议开关',
  );

  if (data.defaultSearchProvider !== undefined) {
    patch.defaultSearchProvider = normalizeSearchProvider(data.defaultSearchProvider);
  }

  if (data.suggestionLimit !== undefined) {
    patch.suggestionLimit = clampSuggestionLimit(data.suggestionLimit);
  }

  // info 网络策略字段
  patch.networkFilterEnabled = normalizeBoolean(
    data.networkFilterEnabled,
    '网络过滤开关',
  );
  const allowedDomains = normalizeDomainList(data.allowedDomains, '允许域名列表');
  if (allowedDomains !== undefined) {
    patch.allowedDomains = allowedDomains;
  }
  const deniedDomains = normalizeDomainList(data.deniedDomains, '拒绝域名列表');
  if (deniedDomains !== undefined) {
    patch.deniedDomains = deniedDomains;
  }

  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<EdgeElectronSettingsDTO>;
};

// info 解析Bing搜索建议
const parseBingSuggestions = (value: unknown, limit: number) => {
  if (!Array.isArray(value) || !Array.isArray(value[1])) {
    return [];
  }

  const suggestions = value[1]
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);

  return Array.from(new Set(suggestions)).slice(0, limit);
};

// info 查询Edge Electron设置
export const querySettings = async (_: EdgeElectronSettingsQueryProps) => {
  const settings = await EdgeElectronSettingsStore.queryOrCreate();

  // info 每次查询顺带刷新策略（覆盖启动时加载失败的场景）
  void applyEdgeNetworkPolicyFromStore();

  return {
    data: EdgeElectronSettingsStore.toDTO(settings),
  };
};

// info 更新Edge Electron设置
export const updateSettings = async (requestData: EdgeElectronSettingsUpdateProps) => {
  const {
    requestBody: { body },
  } = requestData;
  const patch = normalizeSettingsPatch(body.data || {});
  const settings = await EdgeElectronSettingsStore.updateSettings(patch);

  // info 网络策略即时生效
  await applyEdgeNetworkPolicyFromStore();

  return {
    data: EdgeElectronSettingsStore.toDTO(settings),
  };
};

// info 重置Edge Electron设置
export const resetSettings = async (_: EdgeElectronSettingsResetProps) => {
  const settings = await EdgeElectronSettingsStore.resetSettings();

  // info 重置后策略回到默认（关闭=放行一切）
  await applyEdgeNetworkPolicyFromStore();

  return {
    data: EdgeElectronSettingsStore.toDTO(settings),
  };
};

// info 查询Edge搜索建议
export const querySearchSuggest = async (requestData: EdgeSearchSuggestProps) => {
  const {
    requestBody: { body },
  } = requestData;
  const settings = EdgeElectronSettingsStore.toDTO(
    await EdgeElectronSettingsStore.queryOrCreate(),
  );

  if (!settings.enableSearchSuggestions) {
    return {
      data: {
        suggestions: [],
      },
    };
  }

  const keyword = body.keyword?.trim();

  if (!keyword) {
    return {
      data: {
        suggestions: [],
      },
    };
  }

  const provider = normalizeSearchProvider(body.provider || EDGE_ELECTRON_DEFAULT_SETTINGS.defaultSearchProvider);
  const limit = clampSuggestionLimit(body.limit || settings.suggestionLimit);

  if (provider !== 'bing') {
    return {
      data: {
        suggestions: [],
      },
    };
  }

  try {
    const url = new URL(BING_SUGGESTION_URL);
    url.searchParams.set('query', keyword);
    const response = await fetch(url.toString());
    const value = await response.json() as unknown;

    return {
      data: {
        suggestions: parseBingSuggestions(value, limit),
      },
    };
  } catch {
    return {
      data: {
        suggestions: [],
      },
    };
  }
};

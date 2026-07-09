import type { LogicFuncProps } from '../../router';
import { EdgeElectronSettingsStore } from '../../store/edge/settings';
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
type EdgeElectronSettingsUpdateProps = LogicFuncProps<
  EdgeElectronSettingsResponse,
  EdgeElectronSettingsUpdateRequest
>;

// info 设置重置入参
type EdgeElectronSettingsResetProps = LogicFuncProps<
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

  return {
    data: EdgeElectronSettingsStore.toDTO(settings),
  };
};

// info 重置Edge Electron设置
export const resetSettings = async (_: EdgeElectronSettingsResetProps) => {
  const settings = await EdgeElectronSettingsStore.resetSettings();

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

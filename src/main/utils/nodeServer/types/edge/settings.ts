// info Edge Electron 设置唯一标识
export const EDGE_ELECTRON_SETTINGS_ID = 'edge-electron-default';

// info Edge Electron 默认主页地址
export const EDGE_ELECTRON_DEFAULT_HOME_URL = 'https://www.bing.com';

// info Edge Electron 默认搜索建议数量
export const EDGE_ELECTRON_DEFAULT_SUGGESTION_LIMIT = 8;

// info Edge Electron 搜索服务商
export type EdgeSearchProvider = 'bing' | 'google';

// info Edge Electron 设置数据库模型
export interface EdgeElectronSettingsModel {
  // info 设置唯一标识
  id: string;
  // info 新标签默认地址
  homeUrl: string;
  // info 书签候选开关
  enableBookmarkSuggestions: number;
  // info 历史候选开关
  enableHistorySuggestions: number;
  // info 标签页候选开关
  enableTabSuggestions: number;
  // info 地址补全开关
  enableUrlCompletion: number;
  // info 搜索建议开关
  enableSearchSuggestions: number;
  // info 默认搜索服务商
  defaultSearchProvider: EdgeSearchProvider;
  // info 候选展示数量
  suggestionLimit: number;
  // info AI 浏览器网络过滤开关（0 关闭=放行一切，1 开启）
  networkFilterEnabled: number;
  // info 允许访问的域名列表（JSON 数组文本，非空时未命中一律拒绝）
  allowedDomainsJson: string;
  // info 拒绝访问的域名列表（JSON 数组文本，deny 优先于 allow）
  deniedDomainsJson: string;
  // info 创建时间
  createTime: number;
  // info 更新时间
  updateTime: number;
}

// info Edge Electron 设置传输模型
export interface EdgeElectronSettingsDTO {
  // info 新标签默认地址
  homeUrl: string;
  // info 书签候选开关
  enableBookmarkSuggestions: boolean;
  // info 历史候选开关
  enableHistorySuggestions: boolean;
  // info 标签页候选开关
  enableTabSuggestions: boolean;
  // info 地址补全开关
  enableUrlCompletion: boolean;
  // info 搜索建议开关
  enableSearchSuggestions: boolean;
  // info 默认搜索服务商
  defaultSearchProvider: EdgeSearchProvider;
  // info 候选展示数量
  suggestionLimit: number;
  // info AI 浏览器网络过滤开关（关闭=放行一切）
  networkFilterEnabled: boolean;
  // info 允许访问的域名列表（非空时未命中一律拒绝）
  allowedDomains: string[];
  // info 拒绝访问的域名列表（deny 优先于 allow）
  deniedDomains: string[];
}

// info Edge Electron 设置查询请求
export type EdgeElectronSettingsQueryRequest = Record<string, never>;

// info Edge Electron 设置更新请求
export interface EdgeElectronSettingsUpdateRequest {
  // info 设置更新数据
  data: Partial<EdgeElectronSettingsDTO>;
}

// info Edge Electron 设置重置请求
export type EdgeElectronSettingsResetRequest = Record<string, never>;

// info Edge 搜索建议请求
export interface EdgeSearchSuggestRequest {
  // info 搜索关键词
  keyword: string;
  // info 搜索服务商
  provider?: EdgeSearchProvider;
  // info 返回数量
  limit?: number;
}

// info Edge 搜索建议响应
export interface EdgeSearchSuggestResponse {
  // info 搜索建议列表
  suggestions: string[];
}

// info Edge Electron 默认设置
export const EDGE_ELECTRON_DEFAULT_SETTINGS: EdgeElectronSettingsDTO = {
  homeUrl: EDGE_ELECTRON_DEFAULT_HOME_URL,
  enableBookmarkSuggestions: true,
  enableHistorySuggestions: true,
  enableTabSuggestions: true,
  enableUrlCompletion: true,
  enableSearchSuggestions: false,
  defaultSearchProvider: 'bing',
  suggestionLimit: EDGE_ELECTRON_DEFAULT_SUGGESTION_LIMIT,
  networkFilterEnabled: false,
  allowedDomains: [],
  deniedDomains: [],
};

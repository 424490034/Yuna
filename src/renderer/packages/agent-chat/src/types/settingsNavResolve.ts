/** 设置页导航请求解析：旧导航重定向、tab 深链与原型键防护 */
import {
  ALL_SETTINGS_NAV_IDS,
  LEGACY_SETTINGS_NAV_REDIRECT,
  type LegacySettingsNavId,
  type SettingsNavId,
  type SettingsNavRequest,
  type SettingsNavTabId,
  type SettingsNavTarget,
} from './settingsNav';

/** 聚合面板 tab 白名单（深链参数校验用） */
export const ALL_SETTINGS_NAV_TAB_IDS: SettingsNavTabId[] = [
  'preferences',
  'appearance',
  'editor',
  'autoUpdate',
  'models',
  'modelPricing',
  'plan',
  'agents',
  'prompts',
  'team',
  'bots',
  'search',
  'browser',
  'indexing',
  'codeCli',
  'languageServers',
  'sources',
];

/** 判断 tab 是否在聚合面板 tab 白名单内 */
function isSettingsNavTabId(raw: string): raw is SettingsNavTabId {
  return (ALL_SETTINGS_NAV_TAB_IDS as string[]).includes(raw);
}

/** 拆分导航参数：支持 `id?tab=xxx` 深链，非法 tab 直接丢弃 */
export function parseSettingsNavParam(raw: string): { id: string; tab?: SettingsNavTabId } {
  // info 查询参数分隔位置（无查询串直接返回导航 id）
  const separator = raw.indexOf('?');
  if (separator < 0) {
    return { id: raw.trim() };
  }
  // info 一级导航 id
  const id = raw.slice(0, separator).trim();
  // info 查询串（仅识别 tab 参数）
  const query = raw.slice(separator + 1);
  // info 合法 tab（非法值丢弃）
  const tab = new URLSearchParams(query).get('tab')?.trim() ?? '';
  return tab && isSettingsNavTabId(tab) ? { id, tab } : { id };
}

/** 判断字符串是否为合法的导航请求（新导航、旧导航或带 tab 深链；原型键不得命中） */
export function isKnownSettingsNavRequest(raw: string): raw is SettingsNavRequest {
  const { id } = parseSettingsNavParam(raw);
  return (
    (ALL_SETTINGS_NAV_IDS as string[]).includes(id) ||
    Object.hasOwn(LEGACY_SETTINGS_NAV_REDIRECT, id)
  );
}

/** 将导航请求（新/旧 id，可带 tab）解析为一级导航 + 初始 tab；未知 id 回退通用页 */
export function resolveSettingsNavRequest(raw: string): SettingsNavTarget {
  // info 拆分导航 id 与显式 tab（原型键不会命中重定向表）
  const { id, tab } = parseSettingsNavParam(raw);
  if (Object.hasOwn(LEGACY_SETTINGS_NAV_REDIRECT, id)) {
    const target = LEGACY_SETTINGS_NAV_REDIRECT[id as LegacySettingsNavId];
    return { nav: target.nav, tab: tab ?? target.tab };
  }
  if ((ALL_SETTINGS_NAV_IDS as string[]).includes(id)) {
    return tab ? { nav: id as SettingsNavId, tab } : { nav: id as SettingsNavId };
  }
  return { nav: 'general' };
}

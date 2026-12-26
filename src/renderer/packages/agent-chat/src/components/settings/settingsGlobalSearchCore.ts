/**
 * 设置页全局搜索索引与过滤：基于真实导航与分区定义，提供纯函数匹配/分组。
 */

import type { SettingsNavId, SettingsNavTabId } from '../../types/settingsNav';
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search';

/** 搜索结果跳转目标：一级导航 + 可选分区 tab */
export interface SettingsSearchTarget {
	/** 一级导航 id */
	nav: SettingsNavId;
	/** 分区 tab（缺省跳到面板默认分区） */
	tab?: SettingsNavTabId;
}

/** 页面级索引条目（真实一级导航） */
export interface SettingsSearchPageEntry {
	/** 一级导航 id */
	nav: SettingsNavId;
	/** 页面标题 i18n key */
	titleKey: string;
	/** 页面描述 i18n key（可选） */
	descKey?: string;
	/** 匹配用关键标识（导航 id / 别名） */
	keywords: readonly string[];
}

/** 分区级索引条目（真实面板 tab） */
export interface SettingsSearchSectionEntry {
	/** 所属一级导航 id */
	nav: SettingsNavId;
	/** 分区 tab id */
	tab: SettingsNavTabId;
	/** 分区标题 i18n key */
	titleKey: string;
	/** 分区描述 i18n key（可选） */
	descKey?: string;
	/** 匹配用关键标识（tab id / 别名） */
	keywords: readonly string[];
}

/** 已翻译的分区结果 */
export interface SettingsSearchResult {
	/** 唯一 key（nav:tab） */
	key: string;
	/** 归属一级导航 */
	nav: SettingsNavId;
	/** 分区 tab */
	tab: SettingsNavTabId;
	/** 分区标题 */
	title: string;
	/** 分区描述 */
	description?: string;
}

/** 按页面聚合的搜索结果 */
export interface SettingsSearchGroup {
	/** 一级导航 id */
	nav: SettingsNavId;
	/** 页面标题 */
	pageTitle: string;
	/** 页面描述 */
	pageDescription?: string;
	/** 命中的分区（页面自身命中时可为空，仅展示页头） */
	results: SettingsSearchResult[];
}

/** 页面标题 i18n key（与壳层主标题同口径） */
export function settingsPageTitleKey(nav: SettingsNavId): string {
	return `settings.title.${nav}`;
}

/** 真实设置一级导航索引 */
export const SETTINGS_SEARCH_PAGES: readonly SettingsSearchPageEntry[] = [
	{ nav: 'general', titleKey: 'settings.title.general', descKey: 'settings.globalSearch.desc.general', keywords: ['general', 'preferences', 'network', 'proxy'] },
	{ nav: 'knowledge', titleKey: 'settings.title.knowledge', descKey: 'settings.globalSearch.desc.knowledge', keywords: ['knowledge', 'rag', 'docs'] },
	{ nav: 'models', titleKey: 'settings.title.models', descKey: 'settings.globalSearch.desc.models', keywords: ['models', 'providers'] },
	{ nav: 'agents', titleKey: 'settings.title.agents', descKey: 'settings.globalSearch.desc.agents', keywords: ['agents', 'safety', 'execution'] },
	{ nav: 'agentPresets', titleKey: 'settings.title.agentPresets', descKey: 'settings.globalSearch.desc.agentPresets', keywords: ['agentPresets', 'ptc', 'preset', 'default'] },
	{ nav: 'scheduler', titleKey: 'settings.title.scheduler', descKey: 'settings.globalSearch.desc.scheduler', keywords: ['scheduler', 'autonomous', 'cron', 'task'] },
	{ nav: 'search', titleKey: 'settings.title.search', descKey: 'settings.globalSearch.desc.search', keywords: ['search', 'web', 'engine'] },
	{ nav: 'marketplace', titleKey: 'settings.title.marketplace', descKey: 'settings.globalSearch.desc.marketplace', keywords: ['marketplace', 'market', 'store'] },
	{ nav: 'ecosystem', titleKey: 'settings.title.ecosystem', descKey: 'settings.globalSearch.desc.ecosystem', keywords: ['ecosystem', 'skills', 'plugins', 'mcp'] },
	{ nav: 'externalCalls', titleKey: 'settings.title.externalCalls', descKey: 'settings.globalSearch.desc.externalCalls', keywords: ['external', 'calls', 'capability'] },
	{ nav: 'tools', titleKey: 'settings.title.tools', descKey: 'settings.globalSearch.desc.tools', keywords: ['tools', 'terminal', 'cli'] },
	{ nav: 'localModels', titleKey: 'settings.title.localModels', descKey: 'settings.globalSearch.desc.localModels', keywords: ['local', 'models', 'gateway'] },
	{ nav: 'pet', titleKey: 'settings.title.pet', descKey: 'settings.globalSearch.desc.pet', keywords: ['pet', 'desktop'] },
	{ nav: 'persona', titleKey: 'settings.title.persona', descKey: 'settings.globalSearch.desc.persona', keywords: ['persona', 'character'] },
	{ nav: 'diagnostics', titleKey: 'settings.title.diagnostics', descKey: 'settings.globalSearch.desc.diagnostics', keywords: ['diagnostics', 'debug'] },
	{ nav: 'sessionTransfer', titleKey: 'settings.title.sessionTransfer', descKey: 'settings.globalSearch.desc.sessionTransfer', keywords: ['session', 'transfer', 'import', 'export'] },
	{ nav: 'phase7', titleKey: 'settings.title.phase7', descKey: 'settings.globalSearch.desc.phase7', keywords: ['phase7', 'extensions'] },
];

/** 真实设置分区索引（可经深链落到对应 tab） */
export const SETTINGS_SEARCH_SECTIONS: readonly SettingsSearchSectionEntry[] = [
	// 通用分区
	{ nav: 'general', tab: 'preferences', titleKey: 'settings.tab.preferences', descKey: 'settings.globalSearch.desc.general.preferences', keywords: ['preferences', 'language', 'proxy'] },
	{ nav: 'general', tab: 'appearance', titleKey: 'settings.tab.appearance', descKey: 'settings.globalSearch.desc.general.appearance', keywords: ['appearance', 'theme', 'color'] },
	{ nav: 'general', tab: 'editor', titleKey: 'settings.tab.editor', descKey: 'settings.globalSearch.desc.general.editor', keywords: ['editor', 'display'] },
	{ nav: 'general', tab: 'autoUpdate', titleKey: 'settings.tab.autoUpdate', descKey: 'settings.globalSearch.desc.general.autoUpdate', keywords: ['autoUpdate', 'update', 'channel'] },
	// 模型分区
	{ nav: 'models', tab: 'models', titleKey: 'settings.tab.models', descKey: 'settings.globalSearch.desc.models.models', keywords: ['models', 'providers', 'keys'] },
	{ nav: 'models', tab: 'modelPricing', titleKey: 'settings.tab.modelPricing', descKey: 'settings.globalSearch.desc.models.modelPricing', keywords: ['modelPricing', 'pricing', 'billing'] },
	{ nav: 'models', tab: 'plan', titleKey: 'settings.tab.plan', descKey: 'settings.globalSearch.desc.models.plan', keywords: ['plan', 'usage', 'quota'] },
	// 智能体分区
	{ nav: 'agents', tab: 'agents', titleKey: 'settings.tab.agents', descKey: 'settings.globalSearch.desc.agents.agents', keywords: ['agents', 'behavior', 'tools'] },
	{ nav: 'agents', tab: 'prompts', titleKey: 'settings.tab.prompts', descKey: 'settings.globalSearch.desc.agents.prompts', keywords: ['prompts', 'instructions'] },
	{ nav: 'agents', tab: 'team', titleKey: 'settings.tab.team', descKey: 'settings.globalSearch.desc.agents.team', keywords: ['team', 'roles'] },
	{ nav: 'agents', tab: 'bots', titleKey: 'settings.tab.bots', descKey: 'settings.globalSearch.desc.agents.bots', keywords: ['bots', 'integration'] },
	// 搜索分区
	{ nav: 'search', tab: 'search', titleKey: 'settings.tab.search', descKey: 'settings.globalSearch.desc.search.search', keywords: ['search', 'provider'] },
	{ nav: 'search', tab: 'browser', titleKey: 'settings.tab.browser', descKey: 'settings.globalSearch.desc.search.browser', keywords: ['browser', 'permission'] },
	{ nav: 'search', tab: 'indexing', titleKey: 'settings.tab.indexing', descKey: 'settings.globalSearch.desc.search.indexing', keywords: ['indexing', 'memory', 'scope'] },
	// 工具分区
	{ nav: 'tools', tab: 'codeCli', titleKey: 'settings.tab.codeCli', descKey: 'settings.globalSearch.desc.tools.codeCli', keywords: ['codeCli', 'cli', 'coding'] },
	{ nav: 'tools', tab: 'languageServers', titleKey: 'settings.tab.languageServers', descKey: 'settings.globalSearch.desc.tools.languageServers', keywords: ['languageServers', 'lsp', 'language'] },
	// 生态分区
	{ nav: 'ecosystem', tab: 'sources', titleKey: 'ecosystem.tab.sources', descKey: 'settings.globalSearch.desc.ecosystem.sources', keywords: ['sources', 'skills', 'rules'] },
];

/** 设置搜索索引项 */
type SettingsSearchIndexItem =
	| { kind: 'page'; nav: SettingsNavId; title: string; description?: string; search: readonly string[] }
	| { kind: 'section'; nav: SettingsNavId; tab: SettingsNavTabId; key: string; title: string; description?: string; search: readonly string[] };

/** 设置搜索索引缓存项 */
interface SettingsSearchIndexCacheEntry {
	pages: readonly SettingsSearchPageEntry[];
	sections: readonly SettingsSearchSectionEntry[];
	resolve: (key: string) => string;
	index: TextSearchIndex<SettingsSearchIndexItem>;
	presentations: ReadonlyMap<SettingsNavId, { title: string; description?: string }>;
}

/** 最近使用的设置搜索索引 */
const settingsSearchIndexCache: SettingsSearchIndexCacheEntry[] = [];

/** 设置搜索索引缓存上限 */
const SETTINGS_SEARCH_INDEX_CACHE_LIMIT = 8;

/** 构造并缓存设置搜索索引 */
function getSettingsSearchIndex(
	pages: readonly SettingsSearchPageEntry[],
	sections: readonly SettingsSearchSectionEntry[],
	resolve: (key: string) => string,
): SettingsSearchIndexCacheEntry {
	const cached = settingsSearchIndexCache.find(
		(entry) => entry.pages === pages && entry.sections === sections && entry.resolve === resolve,
	);
	if (cached) {
		return cached;
	}
	const items: SettingsSearchIndexItem[] = [];
	const seenPages = new Set<SettingsNavId>();
	const presentations = new Map<SettingsNavId, { title: string; description?: string }>();
	for (const page of pages) {
		if (seenPages.has(page.nav)) {
			continue;
		}
		seenPages.add(page.nav);
		const title = resolve(page.titleKey);
		const description = page.descKey ? resolve(page.descKey) : undefined;
		presentations.set(page.nav, { title, ...(description ? { description } : {}) });
		items.push({
			kind: 'page',
			nav: page.nav,
			title,
			...(description ? { description } : {}),
			search: [title, description ?? '', page.nav, ...page.keywords],
		});
	}
	const seenSections = new Set<string>();
	for (const section of sections) {
		const key = `${section.nav}:${section.tab}`;
		if (seenSections.has(key) || !seenPages.has(section.nav)) {
			continue;
		}
		seenSections.add(key);
		const title = resolve(section.titleKey);
		const description = section.descKey ? resolve(section.descKey) : undefined;
		items.push({
			kind: 'section',
			nav: section.nav,
			tab: section.tab,
			key,
			title,
			...(description ? { description } : {}),
			search: [title, description ?? '', key, ...section.keywords],
		});
	}
	const index = new TextSearchIndex(items, (item) => ({
		fuzzy: item.search,
		substring: item.search,
	}));
	const entry = { pages, sections, resolve, index, presentations };
	settingsSearchIndexCache.unshift(entry);
	if (settingsSearchIndexCache.length > SETTINGS_SEARCH_INDEX_CACHE_LIMIT) {
		settingsSearchIndexCache.length = SETTINGS_SEARCH_INDEX_CACHE_LIMIT;
	}
	return entry;
}

/** 清空设置搜索索引缓存（测试隔离用） */
export function clearSettingsSearchIndexCacheForTest(): void {
	settingsSearchIndexCache.length = 0;
}

/** 过滤入参 */
export interface FilterSettingsSearchParams {
	/** 查询串 */
	query: string;
	/** 文案解析（通常传入 t） */
	resolve: (key: string) => string;
	/** 自定义页面索引（缺省用内置索引） */
	pages?: readonly SettingsSearchPageEntry[];
	/** 自定义分区索引（缺省用内置索引） */
	sections?: readonly SettingsSearchSectionEntry[];
}

/** 按查询过滤并按页面分组（页面按索引导出顺序，分区按 key 去重） */
export function filterSettingsSearch(params: FilterSettingsSearchParams): SettingsSearchGroup[] {
	const query = params.query.trim();
	if (!query) {
		return [];
	}
	const pages = params.pages ?? SETTINGS_SEARCH_PAGES;
	const sections = params.sections ?? SETTINGS_SEARCH_SECTIONS;
	const cached = getSettingsSearchIndex(pages, sections, params.resolve);
	const ranked = cached.index.search(query);
	const matchedPages = new Set<SettingsNavId>();
	const sectionsByNav = new Map<SettingsNavId, Extract<SettingsSearchIndexItem, { kind: 'section' }>[]>();
	for (const item of ranked) {
		if (item.kind === 'page') {
			matchedPages.add(item.nav);
			continue;
		}
		const items = sectionsByNav.get(item.nav) ?? [];
		items.push(item);
		sectionsByNav.set(item.nav, items);
	}

	// 按真实页面索引顺序输出分组；分区去重已在建索引时完成
	const groups: SettingsSearchGroup[] = [];
	const seenPages = new Set<SettingsNavId>();
	for (const page of pages) {
		if (seenPages.has(page.nav)) {
			continue;
		}
		seenPages.add(page.nav);
		const matchedSections = sectionsByNav.get(page.nav) ?? [];
		if (matchedSections.length === 0 && !matchedPages.has(page.nav)) {
			continue;
		}
		const presentation = cached.presentations.get(page.nav);
		const title = presentation?.title ?? params.resolve(page.titleKey);
		const description = presentation?.description ?? (page.descKey ? params.resolve(page.descKey) : undefined);
		const results: SettingsSearchResult[] = matchedSections.map((item) => ({
			key: item.key,
			nav: item.nav,
			tab: item.tab,
			title: item.title,
			...(item.description ? { description: item.description } : {}),
		}));
		groups.push({
			nav: page.nav,
			pageTitle: title,
			...(description ? { pageDescription: description } : {}),
			results,
		});
	}
	return groups;
}

/**
 * 设置页全局搜索索引与过滤：基于真实导航与分区定义，提供纯函数匹配/分组。
 */

import type { SettingsNavId, SettingsNavTabId } from '../../types/settingsNav';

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

/** 判定查询是否命中任一目标串（子串或子序列模糊匹配，大小写不敏感） */
function matchesQuery(query: string, haystacks: readonly string[]): boolean {
	return haystacks.some((haystack) => {
		const target = haystack.toLowerCase();
		if (!target) {
			return false;
		}
		return target.includes(query) || isSubsequence(query, target);
	});
}

/** 查询字符是否按顺序出现在目标串中 */
function isSubsequence(query: string, target: string): boolean {
	let queryIndex = 0;
	for (let targetIndex = 0; targetIndex < target.length && queryIndex < query.length; targetIndex += 1) {
		if (target[targetIndex] === query[queryIndex]) {
			queryIndex += 1;
		}
	}
	return queryIndex === query.length;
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
	const query = params.query.trim().toLowerCase();
	if (!query) {
		return [];
	}
	const pages = params.pages ?? SETTINGS_SEARCH_PAGES;
	const sections = params.sections ?? SETTINGS_SEARCH_SECTIONS;

	// 建立页面分组（保持索引顺序），并记录页面自身是否命中
	const groups: SettingsSearchGroup[] = [];
	const groupByNav = new Map<SettingsNavId, SettingsSearchGroup>();
	const matchedPages = new Set<SettingsNavId>();
	for (const page of pages) {
		if (groupByNav.has(page.nav)) {
			continue;
		}
		const title = params.resolve(page.titleKey);
		const description = page.descKey ? params.resolve(page.descKey) : undefined;
		const group: SettingsSearchGroup = { nav: page.nav, pageTitle: title, results: [] };
		if (description) {
			group.pageDescription = description;
		}
		groupByNav.set(page.nav, group);
		groups.push(group);
		if (matchesQuery(query, [title, description ?? '', page.nav, ...page.keywords])) {
			matchedPages.add(page.nav);
		}
	}

	// 追加命中的分区（按 nav:tab 去重）
	const seenSection = new Set<string>();
	for (const section of sections) {
		const key = `${section.nav}:${section.tab}`;
		if (seenSection.has(key)) {
			continue;
		}
		const group = groupByNav.get(section.nav);
		if (!group) {
			continue;
		}
		const title = params.resolve(section.titleKey);
		const description = section.descKey ? params.resolve(section.descKey) : undefined;
		if (!matchesQuery(query, [title, description ?? '', key, ...section.keywords])) {
			continue;
		}
		seenSection.add(key);
		group.results.push({ key, nav: section.nav, tab: section.tab, title, ...(description ? { description } : {}) });
	}

	// 仅保留页面命中或有分区命中的分组
	return groups.filter((group) => matchedPages.has(group.nav) || group.results.length > 0);
}

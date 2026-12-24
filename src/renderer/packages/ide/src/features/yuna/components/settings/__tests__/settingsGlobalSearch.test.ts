/**
 * settingsGlobalSearch.test — 设置全局搜索纯函数：标题/描述/key 匹配、分组、空态与去重。
 */
import {
	SETTINGS_SEARCH_PAGES,
	SETTINGS_SEARCH_SECTIONS,
	clearSettingsSearchIndexCacheForTest,
	filterSettingsSearch,
	type SettingsSearchPageEntry,
	type SettingsSearchSectionEntry,
} from '../../../../../../../agent-chat/src/components/settings/settingsGlobalSearchCore';

/** 测试用文案字典 */
const DICT: Record<string, string> = {
	'page.general': '通用设置',
	'desc.general': '语言与网络代理',
	'page.models': '模型',
	'desc.models': '模型提供商',
	'sec.appearance': '外观',
	'desc.appearance': '主题与字体',
	'sec.plan': '用量计划',
	'desc.plan': '配额与计费',
};

/** 文案解析：缺失时返回 key 本身 */
function resolve(key: string): string {
	return DICT[key] ?? key;
}

/** 测试用页面索引 */
const pages: SettingsSearchPageEntry[] = [
	{ nav: 'general', titleKey: 'page.general', descKey: 'desc.general', keywords: ['gen-key', 'shared'] },
	{ nav: 'models', titleKey: 'page.models', descKey: 'desc.models', keywords: ['model-key', 'shared'] },
];

/** 测试用分区索引 */
const sections: SettingsSearchSectionEntry[] = [
	{ nav: 'general', tab: 'appearance', titleKey: 'sec.appearance', descKey: 'desc.appearance', keywords: ['app-key'] },
	{ nav: 'models', tab: 'plan', titleKey: 'sec.plan', descKey: 'desc.plan', keywords: ['plan-key'] },
];

describe('设置全局搜索纯函数', () => {
	it('空查询返回空结果', () => {
		expect(filterSettingsSearch({ query: '   ', resolve, pages, sections })).toEqual([]);
	});

	it('命中页面标题并保留空分区结果', () => {
		const groups = filterSettingsSearch({ query: '通用设置', resolve, pages, sections });
		expect(groups).toHaveLength(1);
		expect(groups[0].nav).toBe('general');
		expect(groups[0].pageTitle).toBe('通用设置');
		expect(groups[0].results).toEqual([]);
	});

	it('命中分区标题', () => {
		const groups = filterSettingsSearch({ query: '外观', resolve, pages, sections });
		expect(groups.map((group) => group.nav)).toEqual(['general']);
		expect(groups[0].results.map((result) => result.key)).toEqual(['general:appearance']);
	});

	it('命中分区描述', () => {
		const groups = filterSettingsSearch({ query: '主题与字体', resolve, pages, sections });
		expect(groups[0].results.map((result) => result.key)).toEqual(['general:appearance']);
		expect(groups[0].results[0].description).toBe('主题与字体');
	});

	it('命中关键标识且大小写不敏感', () => {
		const groups = filterSettingsSearch({ query: 'PLAN-KEY', resolve, pages, sections });
		expect(groups.map((group) => group.nav)).toEqual(['models']);
		expect(groups[0].results.map((result) => result.key)).toEqual(['models:plan']);
	});

	it('支持子序列模糊匹配', () => {
		const groups = filterSettingsSearch({ query: 'plnky', resolve, pages, sections });
		expect(groups[0].results.map((result) => result.key)).toEqual(['models:plan']);
	});

	it('按页面分组并保持索引顺序', () => {
		const groups = filterSettingsSearch({ query: 'shared', resolve, pages, sections });
		expect(groups.map((group) => group.nav)).toEqual(['general', 'models']);
	});

	it('无匹配时返回空结果', () => {
		expect(filterSettingsSearch({ query: 'zzzzzz', resolve, pages, sections })).toEqual([]);
	});

	it('重复分区按 key 去重', () => {
		const duplicated = [...sections, { ...sections[1] }];
		const groups = filterSettingsSearch({ query: 'plan', resolve, pages, sections: duplicated });
		expect(groups[0].results.map((result) => result.key)).toEqual(['models:plan']);
	});

	it('内置索引覆盖真实导航与分区', () => {
		const groups = filterSettingsSearch({ query: 'appearance', resolve: (key) => key });
		expect(groups.some((group) => group.nav === 'general')).toBe(true);
		expect(groups.flatMap((group) => group.results.map((result) => result.key))).toContain('general:appearance');
		expect(SETTINGS_SEARCH_PAGES.length).toBeGreaterThan(0);
		expect(SETTINGS_SEARCH_SECTIONS.length).toBeGreaterThan(0);
	});

	it('相同索引与翻译函数跨查询复用，避免每个按键重建预处理键', () => {
		clearSettingsSearchIndexCacheForTest();
		let resolves = 0;
		const countedResolve = (key: string): string => {
			resolves += 1;
			return DICT[key] ?? key;
		};
		const params = { resolve: countedResolve, pages, sections };
		expect(filterSettingsSearch({ query: '通用', ...params })).toHaveLength(1);
		const firstResolveCount = resolves;
		expect(filterSettingsSearch({ query: '外观', ...params })).toHaveLength(1);
		expect(resolves).toBe(firstResolveCount);
	});
});

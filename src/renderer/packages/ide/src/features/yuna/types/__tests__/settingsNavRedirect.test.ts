/**
 * settingsNavRedirect.test 设置页导航重定向映射回归测试
 *
 * 口径：旧导航必须全部可解析为新导航 + 可选 tab；
 * 未知 id 回退通用页；重定向期不丢深链 tab；
 */
import {
	ALL_SETTINGS_NAV_IDS,
	LEGACY_SETTINGS_NAV_REDIRECT,
	hasSettingsNavOwnTitle,
	isKnownSettingsNavRequest,
	parseSettingsNavParam,
	resolveSettingsNavRequest,
} from '../../../../../../agent-chat/src/types/settingsNav';

describe('resolveSettingsNavRequest 旧导航重定向', () => {
	it('旧导航 id 全部映射到新导航 + 对应 tab', () => {
		const expected: Array<[string, string, string]> = [
			// [旧 id, 新导航, 新 tab]
			['appearance', 'general', 'appearance'],
			['editor', 'general', 'editor'],
			['autoUpdate', 'general', 'autoUpdate'],
			['plan', 'models', 'plan'],
			['prompts', 'agents', 'prompts'],
			['team', 'agents', 'team'],
			['bots', 'agents', 'bots'],
			['browser', 'search', 'browser'],
			['indexing', 'search', 'indexing'],
			['codeCli', 'tools', 'codeCli'],
			['languageServers', 'tools', 'languageServers'],
			['capabilities', 'ecosystem', 'sources'],
		];
		for (const [legacyId, nav, tab] of expected) {
			const target = resolveSettingsNavRequest(legacyId);
			expect(target.nav).toBe(nav);
			expect(target.tab).toBe(tab);
		}
	});

	it('本地模型旧 id 落到一级导航', () => {
		expect(resolveSettingsNavRequest('localModels')).toEqual({ nav: 'localModels' });
	});

	it('旧能力源深链落到生态页来源视图', () => {
		expect(resolveSettingsNavRequest('capabilities')).toEqual({ nav: 'ecosystem', tab: 'sources' });
	});

	it('一级导航 id 原样透传（不带 tab）', () => {
		for (const id of [
			'general',
			'knowledge',
			'models',
			'agents',
			'scheduler',
			'search',
			'marketplace',
			'ecosystem',
			'externalCalls',
			'tools',
			'localModels',
			'pet',
			'persona',
			'diagnostics',
			'sessionTransfer',
			'phase7',
		]) {
			const target = resolveSettingsNavRequest(id);
			expect(target.nav).toBe(id);
			expect(target.tab).toBeUndefined();
		}
	});

	it('七期能力导航 id 原样解析', () => {
		expect(resolveSettingsNavRequest('phase7')).toEqual({ nav: 'phase7' });
	});

	it('未知 id 回退通用页', () => {
		expect(resolveSettingsNavRequest('not-a-nav')).toEqual({ nav: 'general' });
		expect(resolveSettingsNavRequest('')).toEqual({ nav: 'general' });
	});
});

describe('resolveSettingsNavRequest 带 tab 深链', () => {
	it('解析一级导航 + tab 查询参数', () => {
		expect(resolveSettingsNavRequest('ecosystem?tab=sources')).toEqual({
			nav: 'ecosystem',
			tab: 'sources',
		});
	});

	it('未知 tab 被丢弃，仍落到一级导航', () => {
		expect(resolveSettingsNavRequest('ecosystem?tab=unknown')).toEqual({ nav: 'ecosystem' });
	});

	it('空导航 id 视为未知 id', () => {
		expect(parseSettingsNavParam('?tab=sources')).toEqual({ id: '', tab: 'sources' });
		expect(isKnownSettingsNavRequest('?tab=sources')).toBe(false);
	});
});

describe('原型键不得绕过回退', () => {
	it.each(['constructor', '__proto__', 'prototype', 'toString'])(
		'未知原型键 %s 不命中导航且回退通用页',
		(protoKey) => {
			expect(isKnownSettingsNavRequest(protoKey)).toBe(false);
			expect(resolveSettingsNavRequest(protoKey)).toEqual({ nav: 'general' });
		},
	);
});

describe('isKnownSettingsNavRequest 白名单校验', () => {
	it('接受全部新导航 id', () => {
		expect(ALL_SETTINGS_NAV_IDS).toHaveLength(16);
		for (const id of ALL_SETTINGS_NAV_IDS) {
			expect(isKnownSettingsNavRequest(id)).toBe(true);
		}
	});

	it('接受全部旧导航重定向键', () => {
		for (const id of Object.keys(LEGACY_SETTINGS_NAV_REDIRECT)) {
			expect(isKnownSettingsNavRequest(id)).toBe(true);
		}
	});

	it('拒绝未知 id', () => {
		expect(isKnownSettingsNavRequest('terminal')).toBe(false);
		expect(isKnownSettingsNavRequest('about')).toBe(false);
	});
});

describe('hasSettingsNavOwnTitle 页内标题归属', () => {
	it('市场页由页内标题承载，壳层不重复渲染', () => {
		expect(hasSettingsNavOwnTitle('marketplace')).toBe(true);
	});

	it('生态页（含来源视图）由壳层渲染标题', () => {
		expect(hasSettingsNavOwnTitle('ecosystem')).toBe(false);
		expect(hasSettingsNavOwnTitle('general')).toBe(false);
		expect(hasSettingsNavOwnTitle('diagnostics')).toBe(false);
	});
});

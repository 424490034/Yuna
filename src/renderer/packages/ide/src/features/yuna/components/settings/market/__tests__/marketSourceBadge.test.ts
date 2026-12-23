/**
 * marketSourceBadge 用例：显式/推断来源、未知来源隐藏、徽标文案与无障碍文本。
 */
import type { TFunction } from '../../../../../../../../agent-chat/src/i18n';
import { createMarketSourceBadge, resolveMarketSourceKind } from '../../../../../../../../agent-chat/src/components/settings/market/marketSourceBadgeCore';

/** 测试用文案表 */
const LABELS: Record<string, string> = {
	'market.source.label.npm': 'npm',
	'market.source.label.git': 'Git',
	'market.source.label.local': '本地',
	'market.source.label.url': 'URL',
	'market.source.title.npm': '来源：npm registry',
	'market.source.title.git': '来源：Git 仓库',
	'market.source.title.local': '来源：本地',
	'market.source.title.url': '来源：URL',
};

/** 测试用翻译函数：未知 key 原样返回 */
const t: TFunction = (key, params) => {
	if (key === 'market.source.aria') {
		return `来源：${String(params?.source ?? '')}`;
	}
	return LABELS[key] ?? key;
};

describe('resolveMarketSourceKind', () => {
	it('识别显式来源类型', () => {
		expect(resolveMarketSourceKind({ source: 'npm' })).toBe('npm');
		expect(resolveMarketSourceKind({ sourceKind: 'git' })).toBe('git');
		expect(resolveMarketSourceKind({ source: 'directory' })).toBe('local');
		expect(resolveMarketSourceKind({ source: 'https' })).toBe('url');
	});

	it('兼容常见来源别名', () => {
		expect(resolveMarketSourceKind({ source: 'github' })).toBe('git');
		expect(resolveMarketSourceKind({ source: 'file' })).toBe('local');
		expect(resolveMarketSourceKind({ source: 'http' })).toBe('url');
	});

	it('缺省显式来源时按真实字段保守推断', () => {
		expect(resolveMarketSourceKind({ npmLink: 'https://www.npmjs.com/package/demo' })).toBe('npm');
		expect(resolveMarketSourceKind({ repository: 'https://github.com/demo/demo' })).toBe('git');
		expect(resolveMarketSourceKind({ path: 'D:/plugins/demo' })).toBe('local');
		expect(resolveMarketSourceKind({ url: 'https://example.com/demo' })).toBe('url');
	});

	it('显式来源未知时不硬猜', () => {
		expect(
			resolveMarketSourceKind({
				source: 'mystery',
				npmLink: 'https://www.npmjs.com/package/demo',
			}),
		).toBeNull();
	});

	it('无任何来源字段时返回 null', () => {
		expect(resolveMarketSourceKind({})).toBeNull();
		expect(resolveMarketSourceKind({ source: '  ', npmLink: '  ' })).toBeNull();
	});
});

describe('createMarketSourceBadge', () => {
	it.each([
		{
			kind: 'npm' as const,
			input: { npmLink: 'https://www.npmjs.com/package/demo' },
			label: 'npm',
			title: '来源：npm registry',
		},
		{
			kind: 'git' as const,
			input: { source: 'git' },
			label: 'Git',
			title: '来源：Git 仓库',
		},
		{
			kind: 'local' as const,
			input: { source: 'local' },
			label: '本地',
			title: '来源：本地',
		},
		{
			kind: 'url' as const,
			input: { source: 'url' },
			label: 'URL',
			title: '来源：URL',
		},
	])('生成 $kind 来源徽标', ({ kind, input, label, title }) => {
		expect(createMarketSourceBadge(input, t)).toEqual({
			kind,
			label,
			title,
			ariaLabel: `来源：${label}`,
		});
	});

	it('来源未知或缺失时返回 null（不渲染徽标）', () => {
		expect(createMarketSourceBadge({}, t)).toBeNull();
		expect(createMarketSourceBadge({ source: 'mystery' }, t)).toBeNull();
	});
});


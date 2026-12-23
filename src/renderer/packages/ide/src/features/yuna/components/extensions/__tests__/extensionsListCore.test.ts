/**
 * extensionsListCore 单测：列表显示名拆分、排序与字段降级判定（官方列表模板语义）。
 */
import {
	formatInstallCount,
	formatRating,
	isFieldPresent,
	parseExtensionsQuery,
	sortExtensionItems,
	splitExtensionId,
	type SortableExtensionItem,
} from '../../../../../../../agent-chat/src/components/extensions/extensionsListCore';

describe('splitExtensionId 拆分', () => {
	it('publisher.name 拆为两段', () => {
		expect(splitExtensionId('esbenp.prettier-vscode')).toEqual({
			publisher: 'esbenp',
			name: 'prettier-vscode',
		});
	});

	it('无点号 id 全归 name', () => {
		expect(splitExtensionId('plain')).toEqual({ publisher: '', name: 'plain' });
	});
});

describe('formatInstallCount 安装量格式', () => {
	it('千以下原样', () => {
		expect(formatInstallCount(945)).toBe('945');
	});

	it('千以上缩写 k（官方 one decimal 去尾零语义）', () => {
		expect(formatInstallCount(1200000)).toBe('1.2M');
		expect(formatInstallCount(15300)).toBe('15.3k');
		expect(formatInstallCount(1000)).toBe('1k');
	});
});

describe('formatRating 评分格式', () => {
	it('0~5 保留一位小数', () => {
		expect(formatRating(4.5)).toBe('4.5');
		expect(formatRating(5)).toBe('5');
	});

	it('非法值返回 null（降级隐藏）', () => {
		expect(formatRating(Number.NaN)).toBeNull();
		expect(formatRating(-1)).toBeNull();
	});
});

describe('isFieldPresent 字段降级判定', () => {
	it('undefined/null/空串视为缺失', () => {
		expect(isFieldPresent(undefined)).toBe(false);
		expect(isFieldPresent(null)).toBe(false);
		expect(isFieldPresent('')).toBe(false);
	});

	it('非零数字与非空串视为存在', () => {
		expect(isFieldPresent(0)).toBe(false);
		expect(isFieldPresent(3)).toBe(true);
		expect(isFieldPresent('x')).toBe(true);
	});
});

describe('parseExtensionsQuery @语法解析', () => {
	it('纯关键词', () => {
		expect(parseExtensionsQuery('prettier')).toEqual({
			text: 'prettier',
			filter: undefined,
			sortBy: undefined,
		});
	});

	it('@installed 过滤', () => {
		expect(parseExtensionsQuery('@installed lint')).toEqual({
			text: 'lint',
			filter: 'installed',
			sortBy: undefined,
		});
	});

	it('@sort:installs 排序', () => {
		expect(parseExtensionsQuery('@sort:installs')).toEqual({
			text: '',
			filter: undefined,
			sortBy: 'installs',
		});
	});

	it('组合 @installed @sort:rating vue', () => {
		expect(parseExtensionsQuery('@installed @sort:rating vue')).toEqual({
			text: 'vue',
			filter: 'installed',
			sortBy: 'rating',
		});
	});
});

describe('sortExtensionItems 排序', () => {
	const items: SortableExtensionItem[] = [
		{ id: 'a.a', displayName: 'Beta', installCount: 100, rating: 3 },
		{ id: 'b.b', displayName: 'Alpha', installCount: 500, rating: 4.5 },
		{ id: 'c.c', displayName: 'Gamma', installCount: 10, rating: 5 },
	];

	it('installCount 降序', () => {
		expect(sortExtensionItems(items, 'installs').map((i) => i.id)).toEqual(['b.b', 'a.a', 'c.c']);
	});

	it('rating 降序', () => {
		expect(sortExtensionItems(items, 'rating').map((i) => i.id)).toEqual(['c.c', 'b.b', 'a.a']);
	});

	it('name 升序（displayName 不区分大小写）', () => {
		expect(sortExtensionItems(items, 'name').map((i) => i.displayName)).toEqual([
			'Alpha',
			'Beta',
			'Gamma',
		]);
	});

	it('publishedDate 降序（时间戳）', () => {
		const dated: SortableExtensionItem[] = [
			{ id: 'x.x', displayName: 'X', publishedDate: 100 },
			{ id: 'y.y', displayName: 'Y', publishedDate: 300 },
		];
		expect(sortExtensionItems(dated, 'publishedDate').map((i) => i.id)).toEqual(['y.y', 'x.x']);
	});

	it('缺字段条目排尾部（nullish 排后）', () => {
		const partial: SortableExtensionItem[] = [
			{ id: 'n.n', displayName: 'NoData' },
			{ id: 'h.h', displayName: 'HasData', installCount: 1 },
		];
		expect(sortExtensionItems(partial, 'installs').map((i) => i.id)).toEqual(['h.h', 'n.n']);
	});

	it('不修改原数组', () => {
		const original = [...items];
		sortExtensionItems(items, 'name');
		expect(items).toEqual(original);
	});
});

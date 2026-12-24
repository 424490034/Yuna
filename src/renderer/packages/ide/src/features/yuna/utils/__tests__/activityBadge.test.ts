/**
 * activityBadge 单测：活动栏角标聚合与钳制（官方 NumberBadge 语义：0 值不显示）。
 */
import {
	aggregateActivityBadge,
	clampBadgeCount,
	resolveScmActivityBadge,
} from '../../../../../../agent-chat/src/utils/activityBadge';

describe('clampBadgeCount 角标数值钳制', () => {
	it('负数回落 0（不显示）', () => {
		expect(clampBadgeCount(-3)).toBe(0);
	});

	it('非有限数回落 0', () => {
		expect(clampBadgeCount(Number.NaN)).toBe(0);
		expect(clampBadgeCount(Number.POSITIVE_INFINITY)).toBe(0);
	});

	it('小数向上取整（角标只显示整数）', () => {
		expect(clampBadgeCount(2.4)).toBe(3);
	});

	it('正常整数原样返回', () => {
		expect(clampBadgeCount(42)).toBe(42);
	});
});

describe('aggregateActivityBadge 三源聚合', () => {
	it('全部为 0 时返回 null（隐藏角标）', () => {
		expect(
			aggregateActivityBadge({ scmChanges: 0, errorCount: 0, extensionUpdates: 0 })
		).toBeNull();
	});

	it('SCM 变更数优先（官方 SCM 视图源代码管理角标语义）', () => {
		expect(
			aggregateActivityBadge({ scmChanges: 3, errorCount: 5, extensionUpdates: 2 })
		).toEqual({ count: 3, kind: 'scm' });
	});

	it('SCM 为 0 时取问题错误数', () => {
		expect(
			aggregateActivityBadge({ scmChanges: 0, errorCount: 5, extensionUpdates: 2 })
		).toEqual({ count: 5, kind: 'problems' });
	});

	it('仅扩展待更新时取扩展数', () => {
		expect(
			aggregateActivityBadge({ scmChanges: 0, errorCount: 0, extensionUpdates: 2 })
		).toEqual({ count: 2, kind: 'extensions' });
	});

	it('负数与非有限数按 0 参与（脏数据防御）', () => {
		expect(
			aggregateActivityBadge({ scmChanges: -1, errorCount: Number.NaN, extensionUpdates: 4 })
		).toEqual({ count: 4, kind: 'extensions' });
	});

	it('超过 999 时夹到 999+ 阈值内（渲染层显示省略）', () => {
		expect(aggregateActivityBadge({ scmChanges: 1200, errorCount: 0, extensionUpdates: 0 })).toEqual({
			count: 1000,
			kind: 'scm',
		});
	});
});

describe('resolveScmActivityBadge 来源隔离', () => {
	it('问题错误数不会误挂到源代码管理图标', () => {
		const badge = aggregateActivityBadge({ scmChanges: 0, errorCount: 1200, extensionUpdates: 0 });

		expect(resolveScmActivityBadge(badge)).toBeNull();
	});

	it('真实 SCM 变更保留 999+ 角标', () => {
		const badge = aggregateActivityBadge({ scmChanges: 1200, errorCount: 0, extensionUpdates: 0 });

		expect(resolveScmActivityBadge(badge)).toEqual({ count: 1000, kind: 'scm' });
	});
});

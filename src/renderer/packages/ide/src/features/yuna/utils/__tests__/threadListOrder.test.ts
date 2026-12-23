/**
 * threadListOrder.test — 线程列表排序稳定性与空闲提交调度。
 */
import type { ThreadInfo } from '../../../../../../agent-chat/src/types/threadTypes';
import {
	compareThreadRows,
	scheduleThreadOrderCommit,
	sortThreadRows,
	threadOrderEqual,
} from '../../../../../../agent-chat/src/utils/threadListOrder';

/** 构造最小线程行 */
function row(overrides: Partial<ThreadInfo> & Pick<ThreadInfo, 'id'>): ThreadInfo {
	const { id, title, updatedAt, previewCount, ...rest } = overrides;
	return {
		id,
		title: title ?? id,
		updatedAt: updatedAt ?? 0,
		previewCount: previewCount ?? 0,
		...rest,
	};
}

describe('threadListOrder 排序', () => {
	it('置顶优先、更新时间倒序、同时间按标题与 id 稳定兜底', () => {
		const pinned = row({ id: 'pin', updatedAt: 1, pinned: true });
		const newer = row({ id: 'newer', updatedAt: 300, title: 'A' });
		const tieB = row({ id: 'b', updatedAt: 200, title: 'B' });
		const tieC = row({ id: 'c', updatedAt: 200, title: 'C' });
		const rows = [newer, tieC, pinned, tieB];

		const sorted = sortThreadRows(rows);

		expect(sorted.map((item) => item.id)).toEqual(['pin', 'newer', 'b', 'c']);
		// 全序比较在时间完全相同时仍有确定结果
		expect(compareThreadRows(tieB, tieC)).toBeLessThan(0);
	});

	it('排序不修改入参且顺序未变时复用原数组引用', () => {
		const a = row({ id: 'a', updatedAt: 200 });
		const b = row({ id: 'b', updatedAt: 100 });
		const rows = [a, b];

		expect(sortThreadRows(rows)).toBe(rows);
		expect(rows.map((item) => item.id)).toEqual(['a', 'b']);
	});

	it('乱序输入经一次排序后顺序收敛且重复排序引用稳定', () => {
		const rows = [
			row({ id: 'a', updatedAt: 100 }),
			row({ id: 'b', updatedAt: 300 }),
			row({ id: 'c', updatedAt: 200 }),
		];

		const once = sortThreadRows(rows);
		const twice = sortThreadRows(once);

		expect(once.map((item) => item.id)).toEqual(['b', 'c', 'a']);
		expect(twice).toBe(once);
		expect(threadOrderEqual(once, twice)).toBe(true);
	});
});

describe('threadListOrder 空闲调度', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		// 强制走定时器兜底分支，避免环境差异
		Object.defineProperty(window, 'requestIdleCallback', { value: undefined, configurable: true });
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('空闲期执行任务，取消后不再执行', () => {
		const run = jest.fn();
		const cancel = scheduleThreadOrderCommit(run);
		expect(run).not.toHaveBeenCalled();

		jest.advanceTimersByTime(250);
		expect(run).toHaveBeenCalledTimes(1);

		const second = jest.fn();
		const cancelSecond = scheduleThreadOrderCommit(second);
		cancelSecond();
		jest.advanceTimersByTime(250);
		expect(second).not.toHaveBeenCalled();
		expect(cancel).toBeInstanceOf(Function);
	});
});

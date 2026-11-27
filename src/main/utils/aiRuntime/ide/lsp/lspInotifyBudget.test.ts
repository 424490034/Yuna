import {
	LspInotifyBudget,
	resolveInotifyBudgetLimit,
	type LspInotifyWatchHolder,
} from './lspInotifyBudget';

/** 记录被回收目录的持有者 */
function makeHolder(shed: string[], root: string): LspInotifyWatchHolder {
	return {
		shed: (key) => {
			if (key === root) {
				return false;
			}
			shed.push(key);
			return true;
		},
	};
}

describe('LspInotifyBudget', () => {
	it('按份额换算预算，显式 limit 优先', () => {
		expect(resolveInotifyBudgetLimit({ maxUserWatches: 1000, share: 0.25 })).toBe(250);
		expect(resolveInotifyBudgetLimit({ limit: 7, maxUserWatches: 1000 })).toBe(7);
		expect(resolveInotifyBudgetLimit({ maxUserWatches: 0, share: 0.25 })).toBe(0);
	});

	it('预算用尽时拒绝普通目录，树根可强制领取', () => {
		const budget = new LspInotifyBudget(1);
		const holder = makeHolder([], '/ws');
		expect(budget.claim('/ws', holder, { force: true })).toBe(true);
		expect(budget.claim('/ws/a', holder, { force: false })).toBe(false);
		expect(budget.claim('/ws/b', holder, { force: true })).toBe(true);
	});

	it('ENOSPC 减半并按最深最新顺序回收，树根保留', () => {
		const budget = new LspInotifyBudget(4);
		const shed: string[] = [];
		const holder = makeHolder(shed, '/ws');
		for (const key of ['/ws', '/ws/a', '/ws/a/b', '/ws/c']) {
			expect(budget.claim(key, holder, { force: key === '/ws' })).toBe(true);
		}
		budget.exhausted();
		expect(shed).toEqual(['/ws/a/b', '/ws/c']);
		expect(budget.limit).toBe(2);
		expect(budget.heldCount).toBe(2);
		expect(budget.claim('/ws/d', holder, { force: false })).toBe(false);
		budget.release('/ws/a', holder);
		expect(budget.claim('/ws/d', holder, { force: false })).toBe(true);
	});

	it('释放后目录归还预算', () => {
		const budget = new LspInotifyBudget(1);
		const holder = makeHolder([], '/ws');
		expect(budget.claim('/ws/a', holder, { force: false })).toBe(true);
		expect(budget.claim('/ws/b', holder, { force: false })).toBe(false);
		budget.release('/ws/a', holder);
		expect(budget.claim('/ws/b', holder, { force: false })).toBe(true);
	});
});

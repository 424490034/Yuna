/**
 * 后台作业追踪器单测：登记准入、仅观察语义、进程组消失结算、取消杀组。
 */
import { IdeAsyncJobManagerCore } from '../../chat/asyncJobManagerCore';
import {
	createShellBackgroundGroupDeps,
	registerObserveOnlyBackgroundJob,
	type ShellBackgroundGroupDeps,
} from '../shellBackgroundJobTracker';

/** 短延时工具 */
const delay = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 轮询等待条件成立（超时抛错，避免用例挂起） */
async function waitForCondition(cond: () => boolean, timeoutMs = 2000): Promise<void> {
	const start = Date.now();
	while (!cond()) {
		if (Date.now() - start > timeoutMs) {
			throw new Error('等待条件超时');
		}
		await delay(5);
	}
}

/** 构造可切换存活状态的追踪依赖 */
function createFakeDeps(alive: () => boolean): {
	deps: ShellBackgroundGroupDeps;
	killed: { value: boolean };
} {
	const killed = { value: false };
	const deps: ShellBackgroundGroupDeps = {
		platform: 'linux',
		isGroupAlive: () => alive(),
		killGroup: () => {
			killed.value = true;
		},
		pollMs: 5,
	};
	return { deps, killed };
}

/** 构造管理器（记录投递与结算） */
function createManager(): {
	manager: IdeAsyncJobManagerCore;
	delivered: string[];
	settled: string[];
} {
	const delivered: string[] = [];
	const settled: string[] = [];
	const manager = new IdeAsyncJobManagerCore({
		onDeliver: async (info) => {
			delivered.push(info.jobId);
		},
		onSettle: (info) => {
			settled.push(info.jobId);
		},
	});
	return { manager, delivered, settled };
}

describe('registerObserveOnlyBackgroundJob', () => {
	it('进程组存活时登记为仅观察作业，组消失后结算且不自动投递', async () => {
		let alive = true;
		const { deps } = createFakeDeps(() => alive);
		const { manager, delivered } = createManager();
		const id = registerObserveOnlyBackgroundJob({
			manager,
			threadId: 't1',
			label: 'sleep 100',
			pgid: 4321,
			deps,
		});
		expect(id).not.toBeNull();
		expect(manager.get(id as string)?.observeOnly).toBe(true);
		expect(manager.get(id as string)?.status).toBe('running');
		// info 仅观察作业不阻塞线程齐活判定
		expect(manager.hasRunningJobsForThread('t1')).toBe(false);
		alive = false;
		await waitForCondition(() => manager.get(id as string)?.status === 'completed');
		expect(manager.get(id as string)?.delivered).toBe(false);
		expect(delivered).toHaveLength(0);
		void manager.dispose();
	});

	it('取消作业时按组终止并结算为 cancelled', async () => {
		const { deps, killed } = createFakeDeps(() => true);
		const { manager } = createManager();
		const id = registerObserveOnlyBackgroundJob({
			manager,
			threadId: 't1',
			label: 'daemon',
			pgid: 999,
			deps,
		});
		expect(id).not.toBeNull();
		expect(manager.cancel(id as string)).toBe(true);
		await waitForCondition(() => manager.get(id as string)?.status === 'cancelled');
		expect(killed.value).toBe(true);
		void manager.dispose();
	});

	it('进程组已消失时不登记空作业', () => {
		const { deps } = createFakeDeps(() => false);
		const { manager } = createManager();
		const id = registerObserveOnlyBackgroundJob({
			manager,
			threadId: 't1',
			label: 'gone',
			pgid: 100,
			deps,
		});
		expect(id).toBeNull();
		expect(manager.list('t1')).toHaveLength(0);
		void manager.dispose();
	});

	it('非法组号不登记', () => {
		const { deps } = createFakeDeps(() => true);
		const { manager } = createManager();
		expect(
			registerObserveOnlyBackgroundJob({ manager, threadId: 't1', label: 'bad', pgid: -1, deps }),
		).toBeNull();
		expect(
			registerObserveOnlyBackgroundJob({ manager, threadId: 't1', label: 'bad', pgid: 0, deps }),
		).toBeNull();
		void manager.dispose();
	});

	it('Windows 平台不登记（无进程组语义）', () => {
		const { manager } = createManager();
		const deps: ShellBackgroundGroupDeps = {
			platform: 'win32',
			isGroupAlive: () => true,
			killGroup: () => undefined,
			pollMs: 5,
		};
		const id = registerObserveOnlyBackgroundJob({
			manager,
			threadId: 't1',
			label: 'win',
			pgid: 55,
			deps,
		});
		expect(id).toBeNull();
		void manager.dispose();
	});
});

describe('createShellBackgroundGroupDeps', () => {
	it('非当前进程组号探测返回 false（signal 0 语义）', () => {
		const deps = createShellBackgroundGroupDeps('linux');
		// info 极大组号必然不存在
		expect(deps.isGroupAlive(2_000_000_000)).toBe(false);
		// info killGroup 对不存在组静默无副作用
		expect(() => deps.killGroup(2_000_000_000)).not.toThrow();
	});
});

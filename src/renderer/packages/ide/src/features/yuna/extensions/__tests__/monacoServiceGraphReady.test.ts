/**
 * monacoServiceGraphReady 测试：ready 即放行；failed（超时放弃）时轮询官方 initialize
 * 成功后才放行；底层初始化失败落定后返回 false；终态未落定且超限返回 false；
 * idle（无引导链窗口）时守卫主动发起幂等引导后再等待终态。
 */

/** 引导状态替身（可变） */
const bootState = { status: 'idle' as 'idle' | 'loading' | 'ready' | 'failed' };
/** 官方 initialize 终态替身（可变） */
const settleState = { settled: false, successful: false };
/** 终态订阅者集合 */
const listeners = new Set<() => void>();
/** 幂等引导调用计数 */
const bootstrapCalls = { count: 0 };

jest.mock('../../../../../../agent-chat/src/extensions/extHostBoot', () => ({
	getExtHostBootStatus: () => bootState.status,
	subscribeExtHostBootStatus: (listener: () => void) => {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	},
	startExtHostBootstrap: () => {
		bootstrapCalls.count += 1;
		bootState.status = 'loading';
		return Promise.resolve(true);
	},
}));

jest.mock('../../../../../../agent-chat/src/extensions/extHostEntry', () => ({
	isExtHostInitializeSettled: () => settleState.settled,
	isExtHostInitializeSuccessful: () => settleState.successful,
}));

import {
	ensureMonacoServiceGraphReady,
	subscribeMonacoServiceGraphReady,
} from '../monacoServiceGraphReady';

/** 通知引导状态变化 */
function notifyBoot(): void {
	for (const listener of [...listeners]) {
		listener();
	}
}

describe('ensureMonacoServiceGraphReady', () => {
	beforeEach(() => {
		bootState.status = 'idle';
		settleState.settled = false;
		settleState.successful = false;
		listeners.clear();
		bootstrapCalls.count = 0;
	});

	it('引导 ready 即放行', async () => {
		// info 先置终态再启动守卫：初始值读取快路径即可放行
		bootState.status = 'ready';
		await expect(ensureMonacoServiceGraphReady()).resolves.toBe(true);
	});

	it('订阅期间到达 ready 也放行', async () => {
		const task = ensureMonacoServiceGraphReady();
		// info 守卫建立订阅后再通知（微任务已消费），验证事件路径
		bootState.status = 'ready';
		await new Promise((resolve) => setTimeout(resolve, 20));
		notifyBoot();
		await expect(task).resolves.toBe(true);
	});

	it('failed 后轮询到官方 initialize 落定才放行', async () => {
		const task = ensureMonacoServiceGraphReady(5_000);
		bootState.status = 'failed';
		notifyBoot();
		// info failed 只是包装超时：initialize 尚未落定，短暂窗口内不放行
		await new Promise((resolve) => setTimeout(resolve, 400));
		let settled = false;
		void task.then((ok) => {
			settled = ok;
		});
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(settled).toBe(false);
		// info 官方 initialize 成功落定（后台任务完成），守卫随后放行
		settleState.settled = true;
		settleState.successful = true;
		await expect(task).resolves.toBe(true);
	});

	it('官方 initialize 失败落定后立即拒绝放行', async () => {
		const task = ensureMonacoServiceGraphReady(5_000);
		bootState.status = 'failed';
		settleState.settled = true;
		settleState.successful = false;
		notifyBoot();
		await expect(task).resolves.toBe(false);
	});

	it('订阅：官方 initialize 失败落定后立即回调 false 并结束', async () => {
		bootState.status = 'failed';
		settleState.settled = true;
		settleState.successful = false;
		const onReady = jest.fn();
		const unsubscribe = subscribeMonacoServiceGraphReady(onReady, 5_000);
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(onReady).toHaveBeenCalledTimes(1);
		expect(onReady).toHaveBeenCalledWith(false);
		unsubscribe();
	});

	it('终态未落定且超限时返回 false', async () => {
		bootState.status = 'failed';
		const task = ensureMonacoServiceGraphReady(300);
		notifyBoot();
		await expect(task).resolves.toBe(false);
	});

	it('idle 状态下守卫主动发起幂等引导后等待终态', async () => {
		const task = ensureMonacoServiceGraphReady();
		// info idle 兜底：等待前发起一次幂等引导（状态置 loading），后续等待收敛到终态
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(bootstrapCalls.count).toBe(1);
		bootState.status = 'ready';
		notifyBoot();
		await expect(task).resolves.toBe(true);
	});
});

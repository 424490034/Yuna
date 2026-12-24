/**
 * extHostBoot 引导编排用例：内层超时透传、状态流转与超时失败后的可重试性。
 */
import {
	getExtHostBootStatus,
	resetExtHostBootStateForTest,
	startExtHostBootstrap,
	subscribeExtHostBootStatus,
} from '../../../../../../agent-chat/src/extensions/extHostBoot';

/** 宿主初始化替身 */
const mockEnsure = jest.fn();

jest.mock('../../../../../../agent-chat/src/extensions/extHostRuntime', () => ({
	ensureExtHostInitializedFromRpc: (...args: unknown[]) => mockEnsure(...args),
}));

describe('extHostBoot 引导编排', () => {
	beforeEach(() => {
		mockEnsure.mockReset();
		resetExtHostBootStateForTest();
	});

	it('内层超时略早于外层兜底并透传给宿主初始化', async () => {
		mockEnsure.mockResolvedValue(true);
		const states: string[] = [];
		const unsubscribe = subscribeExtHostBootStatus(() => states.push(getExtHostBootStatus()));
		await expect(startExtHostBootstrap({ timeoutMs: 5000 })).resolves.toBe(true);
		expect(mockEnsure).toHaveBeenCalledWith({ timeoutMs: 4500 });
		expect(getExtHostBootStatus()).toBe('ready');
		// info 进度广播（setProgress）与状态广播共用监听器：首尾状态不变，允许中间插入
		expect(states[0]).toBe('loading');
		expect(states[states.length - 1]).toBe('ready');
		unsubscribe();
	});

	it('底层调用超时按失败收敛并允许下一次重新发起', async () => {
		mockEnsure.mockImplementationOnce(() => new Promise<boolean>(() => undefined));
		await expect(startExtHostBootstrap({ timeoutMs: 30 })).resolves.toBe(false);
		expect(getExtHostBootStatus()).toBe('failed');

		mockEnsure.mockResolvedValueOnce(true);
		await expect(startExtHostBootstrap({ timeoutMs: 30 })).resolves.toBe(true);
		expect(mockEnsure).toHaveBeenCalledTimes(2);
		expect(getExtHostBootStatus()).toBe('ready');
	});

	it('底层返回失败后状态为 failed 且后续可重试', async () => {
		mockEnsure.mockResolvedValueOnce(false);
		await expect(startExtHostBootstrap()).resolves.toBe(false);
		expect(getExtHostBootStatus()).toBe('failed');

		mockEnsure.mockResolvedValueOnce(true);
		await expect(startExtHostBootstrap()).resolves.toBe(true);
		expect(getExtHostBootStatus()).toBe('ready');
	});

	it('超时后底层迟到成功时状态翻回 ready，且后续调用直接就绪', async () => {
		const gate: { release?: (value: boolean) => void } = {};
		mockEnsure.mockImplementationOnce(
			() =>
				new Promise<boolean>((resolve) => {
					gate.release = resolve;
				}),
		);
		await expect(startExtHostBootstrap({ timeoutMs: 30 })).resolves.toBe(false);
		expect(getExtHostBootStatus()).toBe('failed');

		gate.release?.(true);
		await Promise.resolve();
		await Promise.resolve();
		expect(getExtHostBootStatus()).toBe('ready');

		await expect(startExtHostBootstrap({ timeoutMs: 30 })).resolves.toBe(true);
		expect(mockEnsure).toHaveBeenCalledTimes(1);
	});
});

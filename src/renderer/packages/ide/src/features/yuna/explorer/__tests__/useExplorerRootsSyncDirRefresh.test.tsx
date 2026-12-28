/**
 * useExplorerRootsSync 定向刷新单测 — dirRefresh 信号消费语义：
 * 仅重拉 targets 内「已加载目录」；未加载目录跳过（懒加载语义）；
 * 消费完成即回调置空；无信号时零副作用（全量 fsEpoch 通道不受影响）。
 */

import { act, renderHook } from '@testing-library/react';
import { createExplorerModel } from '../../../../../../agent-chat/src/explorer/explorerModel';
import { useExplorerRootsSync } from '../../../../../../agent-chat/src/explorer/hooks/useExplorerRootsSync';

/** 构造 hook 参数（模型预置两个已加载目录 + 一个仅声明的未加载目录） */
function makeSetup() {
	const model = createExplorerModel([{ rootKey: 'rk', label: 'proj' }]);
	// info 预置：根与 src 已加载；src/deep 已声明（expand 键存在）但未加载
	model.setRoots([{ rootKey: 'rk', label: 'proj' }]);
	model.loadDir('rk', '', { entries: [{ name: 'src', isDirectory: true, rel: 'src' }], truncated: false, total: 1 });
	model.loadDir('rk', 'src', { entries: [{ name: 'deep', isDirectory: true, rel: 'src/deep' }], truncated: false, total: 1 });
	/** fetchDir 桩：记录调用目标 */
	const fetchDir = jest.fn().mockResolvedValue('loaded');
	/** 消费完成通知桩 */
	const onConsumed = jest.fn();
	const modelRef = { current: model };
	return { model, modelRef, fetchDir, onConsumed };
}

/** 挂载 hook 的通用参数（dirRefresh 由用例注入） */
function makeParams(
	modelRef: { current: ReturnType<typeof createExplorerModel> | null },
	fetchDir: jest.Mock,
	onConsumed: jest.Mock,
	dirRefresh: { targets: readonly { rootKey: string; rel: string }[] } | null,
) {
	return {
		modelRef,
		paramsRef: {
			current: {
				shell: undefined,
				roots: [{ rootKey: 'rk', label: 'proj', exists: true }],
				fsEpoch: 0,
				revealTarget: null,
			},
		},
		rootsSig: 'rk:1:proj',
		fsEpoch: 0,
		dirRefresh,
		onDirRefreshConsumed: onConsumed,
		bumpVersion: () => undefined,
		applyExpanded: () => undefined,
		bumpRestoreEpoch: () => undefined,
		fetchDir: fetchDir as unknown as (rootKey: string, rel: string) => Promise<'loaded' | 'not-found' | 'failed' | 'skipped'>,
	};
}

describe('useExplorerRootsSync 定向刷新', () => {
	it('信号到达：仅重拉 targets 内已加载目录，未加载目录跳过，消费后回调置空', async () => {
		const { modelRef, fetchDir, onConsumed } = makeSetup();
		const props = makeParams(modelRef, fetchDir, onConsumed, {
			targets: [
				{ rootKey: 'rk', rel: '' },
				{ rootKey: 'rk', rel: 'src' },
				{ rootKey: 'rk', rel: 'src/deep' },
				{ rootKey: 'rk', rel: 'ghost' },
			],
		});
		renderHook(() => useExplorerRootsSync(props));
		await act(async () => {});
		// info 仅根与 src 已加载：deep 未加载、ghost 不存在 → 只重拉 2 个
		expect(fetchDir).toHaveBeenCalledTimes(2);
		expect(fetchDir).toHaveBeenCalledWith('rk', '');
		expect(fetchDir).toHaveBeenCalledWith('rk', 'src');
		expect(onConsumed).toHaveBeenCalledTimes(1);
	});

	it('空 targets 信号：零请求且不触发消费回调（防置空接力回环）', async () => {
		const { modelRef, fetchDir, onConsumed } = makeSetup();
		const props = makeParams(modelRef, fetchDir, onConsumed, { targets: [] });
		renderHook(() => useExplorerRootsSync(props));
		await act(async () => {});
		expect(fetchDir).not.toHaveBeenCalled();
		expect(onConsumed).not.toHaveBeenCalled();
	});

	it('信号为 null：零副作用（不重拉、不回调）', async () => {
		const { modelRef, fetchDir, onConsumed } = makeSetup();
		const props = makeParams(modelRef, fetchDir, onConsumed, null);
		renderHook(() => useExplorerRootsSync(props));
		await act(async () => {});
		expect(fetchDir).not.toHaveBeenCalled();
		expect(onConsumed).not.toHaveBeenCalled();
	});
});

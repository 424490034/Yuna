/**
 * usePluginRuntimeState.test — 插件运行态加载与事件驱动刷新
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PluginRuntimeState } from '../../../../../../agent-chat/src/types/pluginRuntimeTypes';
import { usePluginRuntimeState } from '../usePluginRuntimeState';

/** 构造含单条插件模型的运行态 */
function runtimeWith(modelName: string): PluginRuntimeState {
	return {
		plugins: [],
		skills: [],
		commands: [],
		mcpServers: [],
		models: [{ id: `plm-p:${modelName}`, provider: 'p', providerName: 'P', modelName }],
		contributionConflicts: [],
	};
}

/** 可手动落定的 Promise */
function createDeferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

/** 构造带插件变更订阅的 yunaShell 桩 */
function createShell(invoke: jest.Mock) {
	const pluginListeners = new Set<() => void>();
	const runtimeListeners = new Set<() => void>();
	const shell = {
		invoke,
		subscribePluginsChanged: jest.fn((callback: () => void) => {
			pluginListeners.add(callback);
			return () => pluginListeners.delete(callback);
		}),
		subscribePluginRuntimeChanged: jest.fn((callback: () => void) => {
			runtimeListeners.add(callback);
			return () => runtimeListeners.delete(callback);
		}),
	};
	return {
		shell: shell as unknown as NonNullable<Window['yunaShell']>,
		emitPluginsChanged: () => {
			for (const callback of [...pluginListeners]) callback();
		},
		emitRuntimeChanged: () => {
			for (const callback of [...runtimeListeners]) callback();
		},
	};
}

describe('usePluginRuntimeState', () => {
	it('首次加载插件运行态并订阅插件变更与 LLM 目录变更广播', async () => {
		const invoke = jest.fn().mockResolvedValue(runtimeWith('m1'));
		const { shell } = createShell(invoke);
		const { result } = renderHook(() => usePluginRuntimeState(shell, 'ws1'));
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']),
		);
		expect(invoke).toHaveBeenCalledWith('plugins:getRuntimeState');
		expect(shell.subscribePluginsChanged).toHaveBeenCalledTimes(1);
		expect(shell.subscribePluginRuntimeChanged).toHaveBeenCalledTimes(1);
	});

	it('收到 LLM 目录变更广播时后台刷新，刷新期间保留旧快照', async () => {
		const invoke = jest.fn();
		const deferred = createDeferred<PluginRuntimeState>();
		invoke.mockResolvedValueOnce(runtimeWith('m1')).mockReturnValueOnce(deferred.promise);
		const { shell, emitRuntimeChanged } = createShell(invoke);
		const { result } = renderHook(() => usePluginRuntimeState(shell, 'ws1'));
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']),
		);

		act(() => {
			emitRuntimeChanged();
		});
		await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
		expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']);

		deferred.resolve(runtimeWith('m2'));
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m2']),
		);
	});

	it('插件启停广播触发后台刷新', async () => {
		const invoke = jest.fn();
		invoke.mockResolvedValueOnce(runtimeWith('m1')).mockResolvedValueOnce(runtimeWith('m2'));
		const { shell, emitPluginsChanged } = createShell(invoke);
		const { result } = renderHook(() => usePluginRuntimeState(shell, 'ws1'));
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']),
		);
		act(() => {
			emitPluginsChanged();
		});
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m2']),
		);
	});

	it('切换工作区立即清空旧项目贡献，再加载新工作区运行态', async () => {
		const invoke = jest.fn();
		const deferred = createDeferred<PluginRuntimeState>();
		invoke.mockResolvedValueOnce(runtimeWith('m1')).mockReturnValueOnce(deferred.promise);
		const { shell } = createShell(invoke);
		const { result, rerender } = renderHook(
			({ workspace }: { workspace: string }) => usePluginRuntimeState(shell, workspace),
			{ initialProps: { workspace: 'ws1' } },
		);
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']),
		);

		rerender({ workspace: 'ws2' });
		expect(result.current.pluginRuntimeState.models).toEqual([]);
		deferred.resolve(runtimeWith('m2'));
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m2']),
		);
	});

	it('后台刷新失败时保留旧快照', async () => {
		const invoke = jest.fn();
		invoke.mockResolvedValueOnce(runtimeWith('m1')).mockRejectedValueOnce(new Error('boom'));
		const { shell, emitRuntimeChanged } = createShell(invoke);
		const { result } = renderHook(() => usePluginRuntimeState(shell, 'ws1'));
		await waitFor(() =>
			expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']),
		);
		act(() => {
			emitRuntimeChanged();
		});
		await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 260));
		});
		expect(result.current.pluginRuntimeState.models.map((item) => item.modelName)).toEqual(['m1']);
	});
});

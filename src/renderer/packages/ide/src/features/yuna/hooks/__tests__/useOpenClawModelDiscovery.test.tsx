/**
 * useOpenClawModelDiscovery.test — 平台提供商模型拉取 hook 测试
 */
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
	axiosInstance: { post: jest.fn() },
}));

import { act, renderHook, waitFor } from '@testing-library/react';
import {
	useOpenClawModelDiscovery,
	type UseOpenClawModelDiscoveryParams,
} from '../../../../../../agent-chat/src/hooks/useOpenClawModelDiscovery';

/** 可控制的延迟 Promise */
function createDeferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

/** 构造测试用 shell 与基础入参 */
function makeParams(overrides: Partial<UseOpenClawModelDiscoveryParams> = {}) {
	const invoke = jest.fn().mockResolvedValue({ ok: true, models: [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }] });
	const params: UseOpenClawModelDiscoveryParams = {
		shell: { invoke },
		baseUrl: 'https://api.example.com/v1',
		apiKey: 'sk-test',
		apiProtocol: 'openai-completions',
		...overrides,
	};
	return { invoke, params };
}

describe('useOpenClawModelDiscovery', () => {
	it('用当前 URL / API Key / 协议拉取模型列表并解析结果', async () => {
		const { invoke, params } = makeParams();
		const { result } = renderHook(() => useOpenClawModelDiscovery(params));

		await act(async () => {
			await result.current.load();
		});

		expect(invoke).toHaveBeenCalledTimes(1);
		expect(invoke).toHaveBeenCalledWith(
			'settings:discoverProviderModels',
			expect.objectContaining({
				baseURL: 'https://api.example.com/v1',
				apiKey: 'sk-test',
				paradigm: 'openai-compatible',
			}),
		);
		expect(result.current.models.map((item) => item.id)).toEqual(['gpt-4o', 'gpt-4o-mini']);
		expect(result.current.loading).toBe(false);
		expect(result.current.error).toBeNull();
		expect(result.current.loaded).toBe(true);
		expect(result.current.stale).toBe(false);
	});

	it('同一来源已加载时再次打开不重复请求，强制刷新才重新拉取', async () => {
		const { invoke, params } = makeParams();
		const { result } = renderHook(() => useOpenClawModelDiscovery(params));

		await act(async () => {
			await result.current.load();
		});
		await act(async () => {
			await result.current.load();
		});
		expect(invoke).toHaveBeenCalledTimes(1);

		await act(async () => {
			await result.current.load({ force: true });
		});
		expect(invoke).toHaveBeenCalledTimes(2);
	});

	it('表单来源变更后标记 stale 并保留原列表，新来源加载后恢复', async () => {
		const { invoke, params } = makeParams();
		const { result, rerender } = renderHook((props: UseOpenClawModelDiscoveryParams) => useOpenClawModelDiscovery(props), {
			initialProps: params,
		});

		await act(async () => {
			await result.current.load();
		});
		rerender({ ...params, apiKey: 'sk-new' });
		expect(result.current.stale).toBe(true);
		expect(result.current.models.map((item) => item.id)).toEqual(['gpt-4o', 'gpt-4o-mini']);

		invoke.mockResolvedValueOnce({ ok: true, models: [{ id: 'new-model' }] });
		await act(async () => {
			await result.current.load();
		});
		expect(result.current.stale).toBe(false);
		expect(result.current.models.map((item) => item.id)).toEqual(['new-model']);
	});

	it('编辑态 API Key 留空时回退已保存密钥，且后续复用不重复读取', async () => {
		const loadSavedApiKey = jest.fn().mockResolvedValue('sk-saved');
		const { invoke, params } = makeParams({
			apiKey: '',
			editingAccountId: 'acc-1',
			loadSavedApiKey,
		});
		const { result } = renderHook(() => useOpenClawModelDiscovery(params));

		await act(async () => {
			await result.current.load();
		});
		expect(loadSavedApiKey).toHaveBeenCalledWith('acc-1');
		expect(invoke).toHaveBeenCalledWith(
			'settings:discoverProviderModels',
			expect.objectContaining({ apiKey: 'sk-saved' }),
		);

		await act(async () => {
			await result.current.load({ force: true });
		});
		expect(loadSavedApiKey).toHaveBeenCalledTimes(1);
	});

	it('缺少 URL 或 Key 时不发请求并返回明确原因', async () => {
		const missingUrl = makeParams({ baseUrl: '  ' });
		const first = renderHook(() => useOpenClawModelDiscovery(missingUrl.params));
		await act(async () => {
			await first.result.current.load();
		});
		expect(missingUrl.invoke).not.toHaveBeenCalled();
		expect(first.result.current.error).toEqual({ kind: 'missing-url' });

		const missingKey = makeParams({ apiKey: '' });
		const second = renderHook(() => useOpenClawModelDiscovery(missingKey.params));
		await act(async () => {
			await second.result.current.load();
		});
		expect(missingKey.invoke).not.toHaveBeenCalled();
		expect(second.result.current.error).toEqual({ kind: 'missing-key' });
	});

	it('不展示 Base URL 输入的预设允许留空并由协议默认端点兜底', async () => {
		const { invoke, params } = makeParams({ baseUrl: '', requireBaseUrl: false });
		const { result } = renderHook(() => useOpenClawModelDiscovery(params));
		await act(async () => {
			await result.current.load();
		});
		expect(invoke).toHaveBeenCalledWith(
			'settings:discoverProviderModels',
			expect.objectContaining({ baseURL: '', apiKey: 'sk-test' }),
		);
		expect(result.current.error).toBeNull();
	});

	it('无需 API Key 的提供商（如本地 Ollama）允许留空密钥拉取', async () => {
		const { invoke, params } = makeParams({ apiKey: '', requiresApiKey: false });
		const { result } = renderHook(() => useOpenClawModelDiscovery(params));
		await act(async () => {
			await result.current.load();
		});
		expect(invoke).toHaveBeenCalledWith(
			'settings:discoverProviderModels',
			expect.objectContaining({ apiKey: '' }),
		);
		expect(result.current.error).toBeNull();
	});

	it('失败响应透传错误信息并允许重试', async () => {
		const { invoke, params } = makeParams();
		invoke.mockResolvedValueOnce({ ok: false, message: '认证失败' });
		const { result } = renderHook(() => useOpenClawModelDiscovery(params));

		await act(async () => {
			await result.current.load();
		});
		expect(result.current.error).toEqual({ kind: 'request', detail: '认证失败' });
		expect(result.current.loaded).toBe(false);

		await act(async () => {
			await result.current.load();
		});
		expect(result.current.error).toBeNull();
		expect(result.current.models.map((item) => item.id)).toEqual(['gpt-4o', 'gpt-4o-mini']);
	});

	it('旧来源的迟到响应被丢弃，不覆盖新来源结果', async () => {
		const first = createDeferred<unknown>();
		const second = createDeferred<unknown>();
		const { invoke, params } = makeParams();
		invoke.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		const { result, rerender } = renderHook(
			(props: UseOpenClawModelDiscoveryParams) => useOpenClawModelDiscovery(props),
			{ initialProps: params },
		);

		let firstLoad!: Promise<void>;
		act(() => {
			firstLoad = result.current.load();
		});
		rerender({ ...params, baseUrl: 'https://second.example.com/v1' });
		let secondLoad!: Promise<void>;
		act(() => {
			secondLoad = result.current.load();
		});
		await act(async () => {
			second.resolve({ ok: true, models: [{ id: 'second-model' }] });
			await secondLoad;
		});
		await act(async () => {
			first.resolve({ ok: true, models: [{ id: 'first-model' }] });
			await firstLoad;
		});
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.models.map((item) => item.id)).toEqual(['second-model']);
	});
});

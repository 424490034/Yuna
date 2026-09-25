// src/renderer/packages/ide/src/features/yuna/hooks/__tests__/useOpenClawCatalogBridge.test.tsx
// info useOpenClawCatalogBridge 契约测试：目录拉取映射/不可达静默退化/去重标记
import { renderHook, waitFor, act } from '@testing-library/react';
import { useOpenClawCatalogBridge } from '../useOpenClawCatalogBridge';
import type { UserModelEntry } from '../../utils/modelCatalog';

/** axiosInstance mock：post 行为由用例定制，get（提供商列表）默认返回空列表 */
const mockFetch = jest.fn();
const mockFetchProviders = jest.fn();

// info mock axiosInstance（setupAxios 依赖 window.electron/antd，测试中仅验证 hook 调用形态）
jest.mock('../../../../config/setupAxios', () => ({
	axiosInstance: {
		post: (...args: unknown[]) => mockFetch(...args),
		get: (...args: unknown[]) => mockFetchProviders(...args),
	},
}));

/** mock 注入的目录响应（undefined 模拟不可达退化） */
let mockResultData: { result?: Array<{ id: string; name?: string; provider?: string }> } | undefined;

/** 构造 settings 模型条目（仅填契约断言所需字段） */
function makeEntry(requestName: string): UserModelEntry {
	return {
		id: `entry-${Math.random().toString(36).slice(2, 8)}`,
		providerId: 'p1',
		displayName: 'x',
		requestName,
		maxOutputTokens: 16384,
		temperatureMode: 'auto',
	};
}

describe('useOpenClawCatalogBridge', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockResultData = undefined;
		mockFetchProviders.mockResolvedValue({ data: [] });
	});

	it('挂载时拉取目录并映射为 oc: 前缀条目', async () => {
		mockResultData = { result: [{ id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai' }] };
		mockFetch.mockResolvedValue({ data: mockResultData });

		const { result } = renderHook(() => useOpenClawCatalogBridge([]));

		await waitFor(() => {
			expect(result.current.catalogItems).toHaveLength(1);
		});
		expect(mockFetch).toHaveBeenCalledTimes(1);
		expect(result.current.catalogItems[0]).toMatchObject({
			id: 'oc:zai/glm-4.6',
			catalogId: 'zai/glm-4.6',
			alreadyAdded: false,
		});
	});

	it('仅拉取一次（重复渲染不重复请求）', async () => {
		mockResultData = { result: [] };
		mockFetch.mockResolvedValue({ data: mockResultData });

		const { result, rerender } = renderHook(() => useOpenClawCatalogBridge([]));
		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalledTimes(1);
		});
		act(() => {
			rerender();
		});
		expect(mockFetch).toHaveBeenCalledTimes(1);
		expect(result.current.catalogItems).toEqual([]);
	});

	it('端点不可达（响应为空）时静默退化为空数组', async () => {
		mockFetch.mockResolvedValue(undefined);

		const { result } = renderHook(() => useOpenClawCatalogBridge([]));

		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalled();
		});
		expect(result.current.catalogItems).toEqual([]);
	});

	it('settings entries 已含同 requestName 时标记 alreadyAdded', async () => {
		mockResultData = { result: [{ id: 'zai/glm-4.6', name: 'GLM-4.6', provider: 'zai' }] };
		mockFetch.mockResolvedValue({ data: mockResultData });

		const { result } = renderHook(() =>
			useOpenClawCatalogBridge([makeEntry('zai/glm-4.6')])
		);

		await waitFor(() => {
			expect(result.current.catalogItems).toHaveLength(1);
		});
		expect(result.current.catalogItems[0]?.alreadyAdded).toBe(true);
	});
});

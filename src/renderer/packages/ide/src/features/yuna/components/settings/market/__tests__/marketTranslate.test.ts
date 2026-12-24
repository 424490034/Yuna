/**
 * marketTranslate.test — 市场翻译 hook 契约测试
 * 覆盖：首次请求与缓存命中 / 切回原文 / 语种切换 / 并发串行 / 取消响应不落缓存
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { useMarketTranslate } from '../../../../../../../../agent-chat/src/components/settings/market/marketTranslate';

// info 接口层 mock：按调用参数返回译文，供缓存与请求次数断言
const mockFetch = jest.fn();

/** 稳定的 fetch 引用（useRequest 真实实现也保证引用稳定） */
function mockStableFetch(...args: unknown[]) {
	return mockFetch(...args);
}

// info 用固定 fetch 替换 useRequest，避免真实网络请求
jest.mock('../../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => ({
	useRequest: () => [{ data: undefined, loading: false }, mockStableFetch],
}));

/** 构造译文响应 */
function makeResponse(translations: Record<string, string>) {
	return Promise.resolve({ data: { ok: true, translations } });
}

/** 解析目标语种 */
function targetLocaleOf(config: unknown): string {
	return (config as { data: { targetLocale: string } }).data.targetLocale;
}

describe('useMarketTranslate', () => {
	beforeEach(() => {
		mockFetch.mockReset();
		mockFetch.mockImplementation(() => makeResponse({ 'name:1': '译名' }));
	});

	it('翻译后命中缓存不重复请求', async () => {
		const { result } = renderHook(() => useMarketTranslate());
		act(() => {
			result.current.setLocale('zh-CN');
		});
		// info 首次查询 miss 回落原文并触发接口
		let text = '';
		act(() => {
			text = result.current.translateText('name:1', 'Hello');
		});
		expect(text).toBe('Hello');
		await waitFor(() => {
			expect(result.current.translateText('name:1', 'Hello')).toBe('译名');
		});
		expect(mockFetch).toHaveBeenCalledTimes(1);
		// info 同 locale + text 第二次查询直接命中缓存
		expect(result.current.translateText('name:1', 'Hello')).toBe('译名');
		expect(mockFetch).toHaveBeenCalledTimes(1);
	});

	it('切回 origin 返回原文且不发请求', () => {
		const { result } = renderHook(() => useMarketTranslate());
		act(() => {
			result.current.setLocale('en');
			result.current.setLocale('origin');
		});
		expect(result.current.locale).toBe('origin');
		expect(result.current.translateText('name:1', 'Hello')).toBe('Hello');
		act(() => {
			result.current.setLocale('zh-CN');
			result.current.setLocale('origin');
		});
		expect(result.current.translating).toBe(false);
		expect(mockFetch).not.toHaveBeenCalled();
	});

	it('切换目标语种后按语种重新请求', async () => {
		mockFetch
			.mockImplementationOnce(() => makeResponse({ 'name:1': '中文名' }))
			.mockImplementationOnce(() => makeResponse({ 'name:1': 'English Name' }));
		const { result } = renderHook(() => useMarketTranslate());
		act(() => {
			result.current.setLocale('zh-CN');
		});
		act(() => {
			result.current.translateText('name:1', 'Hello');
		});
		await waitFor(() => {
			expect(result.current.translateText('name:1', 'Hello')).toBe('中文名');
		});
		act(() => {
			result.current.setLocale('en');
		});
		await waitFor(() => {
			expect(result.current.translateText('name:1', 'Hello')).toBe('English Name');
		});
		expect(mockFetch).toHaveBeenCalledTimes(2);
	});

	it('快速切换语种时串行请求，不产生错语种缓存', async () => {
		const resolvers = new Map<string, (value: unknown) => void>();
		mockFetch.mockImplementation(
			(config: unknown) =>
				new Promise((resolve) => {
					resolvers.set(targetLocaleOf(config), resolve);
				}),
		);
		const { result } = renderHook(() => useMarketTranslate());
		act(() => {
			result.current.setLocale('zh-CN');
		});
		act(() => {
			result.current.translateText('name:1', 'Hello');
		});
		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalledTimes(1);
		});
		// info zh 在途时切到 en：串行守卫应排队，不并发取消前一个请求
		act(() => {
			result.current.setLocale('en');
		});
		act(() => {
			result.current.translateText('name:1', 'Hello');
		});
		expect(mockFetch).toHaveBeenCalledTimes(1);
		await act(async () => {
			resolvers.get('zh-CN')?.({ data: { ok: true, translations: { 'name:1': '中文' } } });
			await Promise.resolve();
		});
		await waitFor(() => {
			expect(resolvers.has('en')).toBe(true);
		});
		await act(async () => {
			resolvers.get('en')?.({ data: { ok: true, translations: { 'name:1': 'English' } } });
			await Promise.resolve();
		});
		await waitFor(() => {
			expect(result.current.translateText('name:1', 'Hello')).toBe('English');
		});
		act(() => {
			result.current.setLocale('zh-CN');
		});
		expect(result.current.translateText('name:1', 'Hello')).toBe('中文');
		expect(mockFetch).toHaveBeenCalledTimes(2);
	});

	it('取消/空响应不写入缓存，换语种后允许重试', async () => {
		mockFetch.mockResolvedValue(undefined);
		const { result } = renderHook(() => useMarketTranslate());
		act(() => {
			result.current.setLocale('zh-CN');
		});
		act(() => {
			result.current.translateText('name:1', 'Hello');
		});
		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalledTimes(1);
		});
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		// info 空响应视为 miss：保留原文且不写入缓存
		expect(result.current.translateText('name:1', 'Hello')).toBe('Hello');
		expect(mockFetch).toHaveBeenCalledTimes(1);
		// info 换语种清除失败冷却后可重试
		act(() => {
			result.current.setLocale('origin');
		});
		act(() => {
			result.current.setLocale('zh-CN');
		});
		act(() => {
			result.current.translateText('name:1', 'Hello');
		});
		await waitFor(() => {
			expect(mockFetch).toHaveBeenCalledTimes(2);
		});
	});
});

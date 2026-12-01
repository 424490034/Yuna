/**
 * Harness 路由纯逻辑单测：页面键合法性、会话记忆读写、默认路由
 */
import {
	CONSOLE_PAGES,
	DEFAULT_ROUTE,
	HARNESS_PAGE_META,
	SETTINGS_PAGE,
	isHarnessPage,
	persistRoute,
	readStoredRoute,
} from '../route';

/** 会话存储替身（隔离 jsdom sessionStorage 的跨用例残留） */
const memoryStorage = (() => {
	const map = new Map<string, string>();
	return {
		getItem: (key: string): string | null => map.get(key) ?? null,
		setItem: (key: string, value: string): void => {
			map.set(key, value);
		},
		removeItem: (key: string): void => {
			map.delete(key);
		},
		clear: (): void => {
			map.clear();
		},
	};
})();

describe('Harness 路由', () => {
	beforeEach(() => {
		memoryStorage.clear();
		Object.defineProperty(window, 'sessionStorage', {
			value: memoryStorage,
			configurable: true,
		});
	});

	it('六个诊断页 + 设置均有标题与职责说明', () => {
		// 诊断六页标题非空
		for (const page of CONSOLE_PAGES) {
			expect(HARNESS_PAGE_META[page].title.length).toBeGreaterThan(0);
			expect(HARNESS_PAGE_META[page].hint.length).toBeGreaterThan(0);
		}
		// 设置页标题非空
		expect(HARNESS_PAGE_META[SETTINGS_PAGE].title).toBe('设置');
	});

	it('页面键校验只接受六页与设置', () => {
		expect(isHarnessPage('overview')).toBe(true);
		expect(isHarnessPage('watchdog')).toBe(true);
		expect(isHarnessPage('settings')).toBe(true);
		expect(isHarnessPage('chat')).toBe(false);
		expect(isHarnessPage(undefined)).toBe(false);
		expect(isHarnessPage(42)).toBe(false);
	});

	it('无会话记忆时回落默认首页', () => {
		expect(readStoredRoute()).toEqual(DEFAULT_ROUTE);
		expect(DEFAULT_ROUTE).toEqual({ view: 'home', page: 'overview' });
	});

	it('写入后能读回同一条路由（刷新停留在原页）', () => {
		persistRoute({ view: 'console', page: 'execution' });
		expect(readStoredRoute()).toEqual({ view: 'console', page: 'execution' });
	});

	it('非法 view 回落首页、非法 page 回落概览', () => {
		memoryStorage.setItem('yuna:harness-route-v1', JSON.stringify({ view: 'weird', page: 'nope' }));
		expect(readStoredRoute()).toEqual({ view: 'home', page: 'overview' });
	});

	it('内容损坏时回落默认路由且不抛错', () => {
		memoryStorage.setItem('yuna:harness-route-v1', 'not-json');
		expect(() => readStoredRoute()).not.toThrow();
		expect(readStoredRoute()).toEqual(DEFAULT_ROUTE);
	});
});

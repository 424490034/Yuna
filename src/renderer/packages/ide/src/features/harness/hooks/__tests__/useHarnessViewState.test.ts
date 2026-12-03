/**
 * 对话视图界面态持久化单测：sessionStorage 读写与非法输入回落
 */
import { readConvState, writeConvState } from '../useHarnessViewState';

/** 会话存储替身（隔离 jsdom sessionStorage 的跨用例残留） */
let memoryStorage: Map<string, string>;

describe('useHarnessViewState', () => {
	beforeEach(() => {
		memoryStorage = new Map();
		Object.defineProperty(window, 'sessionStorage', {
			configurable: true,
			get: () => ({
				getItem: (key: string) => (memoryStorage.has(key) ? (memoryStorage.get(key) as string) : null),
				setItem: (key: string, value: string) => {
					memoryStorage.set(key, value);
				},
			}),
		});
	});

	it('写入后可读回折叠态与滚动位置', () => {
		writeConvState({ expanded: ['auto-msg-1', 'evt-3'], scrollTop: 240 });
		const state = readConvState();
		expect(state.expanded).toEqual(['auto-msg-1', 'evt-3']);
		expect(state.scrollTop).toBe(240);
	});

	it('缺失时回落空态', () => {
		const state = readConvState();
		expect(state.expanded).toEqual([]);
		expect(state.scrollTop).toBe(0);
	});

	it('非法 JSON 与错误类型回落空态', () => {
		memoryStorage.set('yuna:harness-conv-state-v1', 'not-json');
		expect(readConvState().expanded).toEqual([]);
		memoryStorage.set(
			'yuna:harness-conv-state-v1',
			JSON.stringify({ expanded: 'nope', scrollTop: 'x' }),
		);
		expect(readConvState().expanded).toEqual([]);
		expect(readConvState().scrollTop).toBe(0);
	});
});

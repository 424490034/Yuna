/**
 * useContentSearch 测试：连续按键单飞、旧请求取消不回填、替换输入不触发重搜。
 */
import { act, renderHook } from '@testing-library/react';
import { runSearchStream, type SearchStreamEvent, type SearchStreamRequestOptions } from '../../../../../../agent-chat/src/utils/searchStreamClient';
import {
	SEARCH_DEBOUNCE_MS,
	useContentSearch,
	type ContentSearchInputs,
} from '../../../../../../agent-chat/src/hooks/useContentSearch';

jest.mock('../../../../../../agent-chat/src/utils/searchStreamClient', () => ({
	runSearchStream: jest.fn(),
}));

const runStreamMock = runSearchStream as jest.MockedFunction<typeof runSearchStream>;

/** 一次流式调用记录 */
type StreamCall = {
	options: SearchStreamRequestOptions;
	onEvent: (event: SearchStreamEvent) => void;
	signal: AbortSignal;
	resolve: () => void;
};

/** yunaShell 占位（本 hook 仅透传，不实际调用） */
const shell = {} as unknown as NonNullable<Window['yunaShell']>;

/** 构造搜索输入 */
function makeInputs(overrides: Partial<ContentSearchInputs> = {}): ContentSearchInputs {
	return {
		query: '',
		replacement: '',
		matchCase: false,
		wholeWord: false,
		isRegex: false,
		include: '',
		exclude: '',
		respectGitIgnore: true,
		respectExcludeSettings: true,
		contextLines: 0,
		...overrides,
	};
}

beforeEach(() => {
	jest.useFakeTimers();
	runStreamMock.mockReset();
});

afterEach(() => {
	jest.useRealTimers();
});

describe('useContentSearch 单飞', () => {
	it('连续 10 次按键只发起最后一次搜索', async () => {
		runStreamMock.mockImplementation(async (_options, onEvent) => {
			onEvent({ type: 'done', total: 0, truncated: false });
		});
		const { rerender } = renderHook(
			({ inputs }: { inputs: ContentSearchInputs }) =>
				useContentSearch({ shell, inputs, findScope: null }),
			{ initialProps: { inputs: makeInputs({ query: 'a' }) } },
		);
		for (const query of ['ab', 'abc', 'abcd', 'abcde', 'abcdef', 'abcdefg', 'abcdefgh', 'abcdefghi', 'abcdefghij']) {
			rerender({ inputs: makeInputs({ query }) });
		}
		await act(async () => {
			jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
			await Promise.resolve();
		});
		expect(runStreamMock).toHaveBeenCalledTimes(1);
		expect(runStreamMock.mock.calls[0]?.[0]?.query).toBe('abcdefghij');
	});

	it('新查询中止旧请求，旧请求事件不得回填', async () => {
		const calls: StreamCall[] = [];
		runStreamMock.mockImplementation(
			(options, onEvent, signal) =>
				new Promise<void>((resolve, reject) => {
					calls.push({ options, onEvent, signal, resolve });
					signal.addEventListener('abort', () => {
						const error = new Error('aborted');
						error.name = 'AbortError';
						reject(error);
					});
				}),
		);
		const { rerender, result } = renderHook(
			({ inputs }: { inputs: ContentSearchInputs }) =>
				useContentSearch({ shell, inputs, findScope: null }),
			{ initialProps: { inputs: makeInputs({ query: 'foo' }) } },
		);
		await act(async () => {
			jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
			await Promise.resolve();
		});
		expect(calls).toHaveLength(1);

		// info 旧请求进行中切换查询：旧控制器被 abort
		rerender({ inputs: makeInputs({ query: 'bar' }) });
		await act(async () => {
			jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
			await Promise.resolve();
		});
		expect(calls).toHaveLength(2);
		expect(calls[0]?.signal.aborted).toBe(true);

		// info 旧请求事件迟到：序号不匹配必须丢弃
		await act(async () => {
			calls[0]?.onEvent({
				type: 'match',
				rootKey: 'main',
				rel: 'old.ts',
				fileName: 'old.ts',
				match: { line: 1, endLine: 1, col: 0, preview: 'old', ranges: [{ start: 0, end: 3 }] },
			});
		});

		// info 新请求正常完成
		await act(async () => {
			calls[1]?.onEvent({
				type: 'match',
				rootKey: 'main',
				rel: 'new.ts',
				fileName: 'new.ts',
				match: { line: 2, endLine: 2, col: 0, preview: 'new', ranges: [{ start: 0, end: 3 }] },
			});
			calls[1]?.onEvent({ type: 'done', total: 1, truncated: false });
			calls[1]?.resolve();
			jest.advanceTimersByTime(20);
			await Promise.resolve();
		});

		const outcome = result.current.groups.map((group) => group.rel);
		expect(outcome).toEqual(['new.ts']);
	});

	it('替换输入变化不触发重搜，也不重复记录历史', async () => {
		runStreamMock.mockImplementation(async (_options, onEvent) => {
			onEvent({ type: 'done', total: 0, truncated: false });
		});
		const onRecord = jest.fn();
		const { rerender } = renderHook(
			({ inputs }: { inputs: ContentSearchInputs }) =>
				useContentSearch({ shell, inputs, findScope: null, onRecord }),
			{ initialProps: { inputs: makeInputs({ query: 'foo' }) } },
		);
		await act(async () => {
			jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
			await Promise.resolve();
		});
		expect(runStreamMock).toHaveBeenCalledTimes(1);
		expect(onRecord).toHaveBeenCalledTimes(1);

		rerender({ inputs: makeInputs({ query: 'foo', replacement: 'bar' }) });
		await act(async () => {
			jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 10);
			await Promise.resolve();
		});
		// info 替换框输入不进入搜索依赖，不产生新请求与历史写入
		expect(runStreamMock).toHaveBeenCalledTimes(1);
		expect(onRecord).toHaveBeenCalledTimes(1);
		expect(onRecord).toHaveBeenCalledWith('query', 'foo');
	});
});

import { act, renderHook } from '@testing-library/react';
import { useCommitMessageHistory, isCursorAtFirstLine, isCursorAtLastLine } from '../../../../../../agent-chat/src/hooks/useCommitMessageHistory';

type Shell = NonNullable<Window['yunaShell']>;

/** shell 桩：按预设响应序列回放 git:logGraph 结果（对象直接返回，函数则调用取值） */
function makeShell(responses: Array<(() => Promise<unknown> | unknown) | Record<string, unknown>>) {
	const invoke = jest.fn(async () => {
		const next = responses.shift();
		if (next === undefined) {
			return { ok: true, commits: [] };
		}
		return typeof next === 'function' ? next() : next;
	});
	return { shell: { invoke } as unknown as Shell, invoke };
}

/** 单条历史提交桩（subject + body） */
const commitStub = { subject: 'feat: demo', body: 'body line' };

describe('useCommitMessageHistory', () => {
	it('首次浏览以 (20,0,"",rootKey) 参数拉取历史并返回完整消息', async () => {
		const { shell, invoke } = makeShell([{ ok: true, commits: [commitStub] }]);
		const { result } = renderHook(() => useCommitMessageHistory(shell, 'd:/code/ref'));

		let msg: string | null = null;
		await act(async () => {
			msg = await result.current.browse(1, 'draft');
		});

		// info 回归锁：rootKey 必须落在第 5 参（cwd 路由位），第 4 参为 refFilter 空串
		expect(invoke).toHaveBeenCalledWith('git:logGraph', 20, 0, '', 'd:/code/ref');
		expect(msg).toBe('feat: demo\n\nbody line');
	});

	it('空 body 提交仅返回 subject', async () => {
		const { shell } = makeShell([{ ok: true, commits: [{ subject: 'chore: bump', body: '' }] }]);
		const { result } = renderHook(() => useCommitMessageHistory(shell, 'main'));

		let msg: string | null = null;
		await act(async () => {
			msg = await result.current.browse(1, '');
		});
		expect(msg).toBe('chore: bump');
	});

	it('失败响应返回 null 且不缓存，下次浏览重试拉取', async () => {
		const { shell, invoke } = makeShell([
			{ ok: false, error: 'git command failed' },
			{ ok: true, commits: [commitStub] },
		]);
		const { result } = renderHook(() => useCommitMessageHistory(shell, 'main'));

		let first: string | null = 'x';
		await act(async () => {
			first = await result.current.browse(1, '');
		});
		expect(first).toBeNull();

		// info 失败不得缓存：第二次浏览重新发起请求并成功
		let second: string | null = null;
		await act(async () => {
			second = await result.current.browse(1, '');
		});
		expect(invoke).toHaveBeenCalledTimes(2);
		expect(second).toBe('feat: demo\n\nbody line');
	});

	it('invoke 抛错时静默返回 null（不产生未捕获拒绝）', async () => {
		const { shell } = makeShell([
			() => Promise.reject(new Error('network down')),
		]);
		const { result } = renderHook(() => useCommitMessageHistory(shell, 'main'));

		let msg: string | null = 'x';
		await act(async () => {
			msg = await result.current.browse(1, '');
		});
		expect(msg).toBeNull();
	});

	it('提交成功 reset 后历史缓存失效，重新拉取最新提交', async () => {
		const { shell, invoke } = makeShell([
			{ ok: true, commits: [commitStub] },
			{ ok: true, commits: [{ subject: 'feat: after commit', body: '' }] },
		]);
		const { result } = renderHook(() => useCommitMessageHistory(shell, 'main'));

		await act(async () => {
			await result.current.browse(1, '');
		});
		expect(invoke).toHaveBeenCalledTimes(1);

		await act(async () => {
			result.current.reset();
		});

		let msg: string | null = null;
		await act(async () => {
			msg = await result.current.browse(1, '');
		});
		expect(invoke).toHaveBeenCalledTimes(2);
		expect(msg).toBe('feat: after commit');
	});
});

describe('光标行位判定', () => {
	it('首行判定：光标前无换行为首行', () => {
		const el = { value: 'one\ntwo', selectionStart: 3 } as HTMLTextAreaElement;
		expect(isCursorAtFirstLine(el)).toBe(true);
		const el2 = { value: 'one\ntwo', selectionStart: 5 } as HTMLTextAreaElement;
		expect(isCursorAtFirstLine(el2)).toBe(false);
	});

	it('末行判定：光标后无换行为末行', () => {
		const el = { value: 'one\ntwo', selectionEnd: 7 } as HTMLTextAreaElement;
		expect(isCursorAtLastLine(el)).toBe(true);
		const el2 = { value: 'one\ntwo', selectionEnd: 3 } as HTMLTextAreaElement;
		expect(isCursorAtLastLine(el2)).toBe(false);
	});
});

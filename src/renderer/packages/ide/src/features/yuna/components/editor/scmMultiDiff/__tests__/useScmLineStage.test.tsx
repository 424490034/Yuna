/**
 * useScmLineStage hook 测试：HEAD 原稿加载、块级暂存调用契约、取消暂存与还原。
 */
import { renderHook, waitFor, act } from '@testing-library/react';
import { useScmLineStage } from '../useScmLineStage';

/** 构造 shell 桩 */
function makeShell(overrides: Partial<Record<string, (...args: unknown[]) => Promise<unknown>>> = {}) {
	const calls: Array<{ channel: string; args: unknown[] }> = [];
	const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
		calls.push({ channel, args });
		const h = overrides[channel];
		if (h) {
			return h(...args);
		}
		return { ok: true };
	});
	return { shell: { invoke } as unknown as NonNullable<Window['yunaShell']>, invoke, calls };
}

/** 标准 diff 样例（单 hunk 修改块） */
const DIFF = '@@ -1,2 +1,2 @@\n line1\n-old line2\n+new line2\n line3';

describe('useScmLineStage', () => {
	it('加载 HEAD 原稿并解析 hunk', async () => {
		const { shell } = makeShell({
			'git:showFile': async () => ({ ok: true, content: 'line1\nold line2\nline3' }),
		});
		const { result } = renderHook(() =>
			useScmLineStage({ shell, rootKey: 'main', rel: 'a.txt', diff: DIFF, onMutated: jest.fn() }),
		);
		await waitFor(() => expect(result.current.originalContent).toBe('line1\nold line2\nline3'));
		expect(result.current.hunks).toHaveLength(1);
	});

	it('stageHunk 以正确契约调用 git:stageRange', async () => {
		const { shell, calls } = makeShell({
			'git:showFile': async () => ({ ok: true, content: 'line1\nold line2\nline3' }),
		});
		const onMutated = jest.fn();
		const { result } = renderHook(() =>
			useScmLineStage({ shell, rootKey: 'main', rel: 'a.txt', diff: DIFF, onMutated }),
		);
		await waitFor(() => expect(result.current.hunks).toHaveLength(1));
		await act(async () => {
			await result.current.stageHunk(result.current.hunks[0]!);
		});
		const stageCall = calls.find((c) => c.channel === 'git:stageRange');
		expect(stageCall).toBeTruthy();
		const payload = stageCall!.args[0] as { rel: string; selection: { start: number; end: number }; changes: unknown[] };
		expect(payload.rel).toBe('a.txt');
		expect(payload.selection).toEqual({ start: 1, end: 3 });
		expect(payload.changes).toHaveLength(1);
		expect(onMutated).toHaveBeenCalledTimes(1);
	});

	it('HEAD 无文件（新增文件）按空原稿处理，块级暂存可用', async () => {
		const { shell } = makeShell({
			'git:showFile': async () => ({ ok: false }),
		});
		const { result } = renderHook(() =>
			useScmLineStage({ shell, rootKey: 'main', rel: 'new.txt', diff: '@@ -0,0 +1,2 @@\n+a\n+b', onMutated: jest.fn() }),
		);
		await waitFor(() => expect(result.current.originalContent).toBe(''));
		expect(result.current.hunks).toHaveLength(1);
	});

	it('unstageFile/revertFile 调用对应通道并触发刷新', async () => {
		const { shell, calls } = makeShell({
			'git:showFile': async () => ({ ok: true, content: 'x' }),
		});
		const onMutated = jest.fn();
		const { result } = renderHook(() =>
			useScmLineStage({ shell, rootKey: 'ref1', rel: 'b.txt', diff: DIFF, onMutated }),
		);
		await waitFor(() => expect(result.current.originalContent).not.toBeNull());
		await act(async () => {
			await result.current.unstageFile();
		});
		await act(async () => {
			await result.current.revertFile();
		});
		expect(calls.find((c) => c.channel === 'git:unstage')?.args).toEqual(['b.txt', 'ref1']);
		expect(calls.find((c) => c.channel === 'git:clean')?.args).toEqual(['b.txt', undefined, 'ref1']);
		expect(onMutated).toHaveBeenCalledTimes(2);
	});
});

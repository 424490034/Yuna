/**
 * useScmCommitComposer 测试：提交选项映射、署名、提交后动作与智能提交门禁。
 */

import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider } from '../../../../i18n';
import { useScmViewPrefs } from '../../../../hooks/useScmViewPrefs';
import { useScmCommitComposer, type ScmCommitComposerParams } from '../useScmCommitComposer';
import type { ScmCommitOnceAction } from '../types';

/** 包裹国际化 Provider */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 渲染 composer 并返回提交桩与偏好设置 */
function renderComposer(overrides: Partial<ScmCommitComposerParams> = {}) {
	const commit = jest.fn(async () => true);
	const runAfter = jest.fn(async () => undefined);
	const params: ScmCommitComposerParams = {
		shell: undefined,
		rootKey: 'main',
		changeCount: 1,
		buildMessage: () => 'auto message',
		commit,
		runAfter,
		...overrides,
	};
	const view = renderHook(() => useScmCommitComposer(params), { wrapper });
	const prefsView = renderHook(() => useScmViewPrefs(), { wrapper });
	return { ...view, commit, runAfter, prefs: prefsView.result };
}

beforeEach(() => {
	// 每个用例先恢复默认偏好，避免模块级共享状态互相污染
	const reset = renderHook(() => useScmViewPrefs(), { wrapper });
	act(() => reset.result.current.reset());
	reset.unmount();
});

describe('useScmCommitComposer submitOnce', () => {
	const cases: Array<{ action: ScmCommitOnceAction; message: string; options: Record<string, boolean> }> = [
		{ action: 'commitAmend', message: '', options: { amend: true } },
		{ action: 'commitSignoff', message: 'auto message', options: { signoff: true } },
		{ action: 'commitAll', message: 'auto message', options: { all: true } },
		{ action: 'commitNoVerify', message: 'auto message', options: { noVerify: true } },
	];

	it.each(cases)('$action 映射为 $options', async ({ action, message, options }) => {
		const { result, commit } = renderComposer();
		let ok = false;

		await act(async () => {
			ok = await result.current.submitOnce(action);
		});

		expect(ok).toBe(true);
		expect(commit).toHaveBeenCalledWith(message, options);
	});
});

describe('useScmCommitComposer 署名设置', () => {
	it('alwaysSignOff 开启时普通提交自动追加 signoff', async () => {
		const { result, commit, prefs } = renderComposer();
		act(() => prefs.current.setAlwaysSignOff(true));

		await act(async () => {
			await result.current.submit();
		});

		expect(commit).toHaveBeenCalledWith('auto message', { signoff: true });
	});

	it('显式 signoff:false 不被设置覆盖', async () => {
		const { result, commit, prefs } = renderComposer();
		act(() => prefs.current.setAlwaysSignOff(true));

		await act(async () => {
			await result.current.submit({ signoff: false });
		});

		expect(commit).toHaveBeenCalledWith('auto message', { signoff: false });
	});
});

describe('useScmCommitComposer 提交后动作', () => {
	it('postCommitCommand=push 时普通提交成功后推送', async () => {
		const { result, runAfter, prefs } = renderComposer();
		act(() => prefs.current.setPostCommitCommand('push'));

		await act(async () => {
			await result.current.runAction('commit');
		});

		expect(runAfter).toHaveBeenCalledWith('commitPush');
	});

	it('postCommitCommand=sync 时普通提交成功后同步', async () => {
		const { result, runAfter, prefs } = renderComposer();
		act(() => prefs.current.setPostCommitCommand('sync'));

		await act(async () => {
			await result.current.runAction('commit');
		});

		expect(runAfter).toHaveBeenCalledWith('commitSync');
	});

	it('postCommitCommand=none 时不追加动作', async () => {
		const { result, runAfter } = renderComposer();

		await act(async () => {
			await result.current.runAction('commit');
		});

		expect(runAfter).not.toHaveBeenCalled();
	});

	it('提交失败时不执行提交后动作', async () => {
		const { result, runAfter, prefs } = renderComposer({ commit: jest.fn(async () => false) });
		act(() => prefs.current.setPostCommitCommand('push'));

		await act(async () => {
			await result.current.runAction('commit');
		});

		expect(runAfter).not.toHaveBeenCalled();
	});
});

describe('useScmCommitComposer 智能提交门禁', () => {
	it('暂存区为空且未启用智能提交时阻止主提交', async () => {
		const { result, commit } = renderComposer({ changeCount: 2, stagedCount: 0 });
		let ok = true;

		await act(async () => {
			ok = await result.current.submit();
		});

		expect(result.current.smartCommitBlocked).toBe(true);
		expect(ok).toBe(false);
		expect(commit).not.toHaveBeenCalled();
	});

	it('启用智能提交后允许提交', async () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setEnableSmartCommit(true));
		let ok = false;

		await act(async () => {
			ok = await result.current.submit();
		});

		expect(result.current.smartCommitBlocked).toBe(false);
		expect(ok).toBe(true);
		expect(commit).toHaveBeenCalledWith('auto message', undefined);
	});

	it('提示智能提交开启时仍不静默暂存', async () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(true));

		await act(async () => {
			await result.current.submit();
		});

		expect(result.current.smartCommitBlocked).toBe(true);
		expect(commit).not.toHaveBeenCalled();
	});

	it('显式提交全部不受智能提交门禁影响', async () => {
		const { result, commit } = renderComposer({ changeCount: 2, stagedCount: 0 });

		await act(async () => {
			await result.current.submitOnce('commitAll');
		});

		expect(commit).toHaveBeenCalledWith('auto message', { all: true });
	});

	it('有暂存内容时不受智能提交门禁影响', async () => {
		const { result, commit } = renderComposer({ changeCount: 2, stagedCount: 1 });

		await act(async () => {
			await result.current.submit();
		});

		expect(result.current.smartCommitBlocked).toBe(false);
		expect(commit).toHaveBeenCalledWith('auto message', undefined);
	});
});

describe('useScmCommitComposer 智能提交提示', () => {
	it('建议智能提交开启时请求提交只弹出提示不直接提交', async () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(true));

		act(() => {
			result.current.requestAction('commit');
		});

		expect(result.current.smartCommitPrompt?.open).toBe(true);
		expect(commit).not.toHaveBeenCalled();
	});

	it('建议智能提交关闭时请求提交静默返回', () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(false));

		act(() => {
			result.current.requestAction('commit');
		});

		expect(result.current.smartCommitPrompt).toBeUndefined();
		expect(commit).not.toHaveBeenCalled();
	});

	it('选择「是」按全量暂存提交并执行提交后推送', async () => {
		const { result, commit, runAfter, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(true));
		act(() => {
			result.current.requestAction('commitPush');
		});

		await act(async () => {
			result.current.smartCommitPrompt?.onYes();
			await Promise.resolve();
		});

		expect(commit).toHaveBeenCalledWith('auto message', { all: true });
		expect(runAfter).toHaveBeenCalledWith('commitPush');
		expect(result.current.smartCommitPrompt).toBeUndefined();
	});

	it('选择「始终」启用智能提交并全量提交', async () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(true));
		act(() => {
			result.current.requestAction('commit');
		});

		await act(async () => {
			result.current.smartCommitPrompt?.onAlways();
			await Promise.resolve();
		});

		expect(prefs.current.enableSmartCommit).toBe(true);
		expect(commit).toHaveBeenCalledWith('auto message', { all: true });
	});

	it('选择「从不」关闭建议智能提交且不提交', () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(true));
		act(() => {
			result.current.requestAction('commit');
		});

		act(() => {
			result.current.smartCommitPrompt?.onNever();
		});

		expect(prefs.current.suggestSmartCommit).toBe(false);
		expect(commit).not.toHaveBeenCalled();
		expect(result.current.smartCommitPrompt).toBeUndefined();
	});

	it('取消提示后不提交', () => {
		const { result, commit, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setSuggestSmartCommit(true));
		act(() => {
			result.current.requestAction('commit');
		});

		act(() => {
			result.current.smartCommitPrompt?.onCancel();
		});

		expect(commit).not.toHaveBeenCalled();
		expect(result.current.smartCommitPrompt).toBeUndefined();
	});

	it('普通提交后动作设置在全量提交时同样生效', async () => {
		const { result, runAfter, prefs } = renderComposer({ changeCount: 2, stagedCount: 0 });
		act(() => prefs.current.setPostCommitCommand('sync'));

		await act(async () => {
			await result.current.runActionAll('commit');
		});

		expect(runAfter).toHaveBeenCalledWith('commitSync');
	});
});

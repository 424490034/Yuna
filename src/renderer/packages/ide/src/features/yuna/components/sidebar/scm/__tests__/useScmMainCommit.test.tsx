/**
 * useScmMainCommit 测试：无暂存但有工作区变更时提交按钮可用与提示门禁。
 */

import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { useScmViewPrefs } from '../../../../../../../../agent-chat/src/hooks/useScmViewPrefs';
import type { ScmWriteActions } from '../../../../../../../../agent-chat/src/hooks/useScmWriteActions';
import { useScmMainCommit, type ScmMainCommitParams } from '../../../../../../../../agent-chat/src/components/sidebar/scm/useScmMainCommit';

/** 包裹国际化 Provider */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 构造主项目写操作桩（仅覆盖提交相关入口） */
function makeActions() {
	return {
		busy: false,
		commit: jest.fn(async () => true),
		commitOptions: jest.fn(async () => ({ canAmend: true })),
		push: jest.fn(async () => true),
		sync: jest.fn(async () => true),
	} as unknown as ScmWriteActions;
}

/** 渲染主项目提交 hook */
function renderCommit(overrides: Partial<ScmMainCommitParams> = {}) {
	const actions = makeActions();
	const params: ScmMainCommitParams = {
		t: (key) => key,
		shell: undefined,
		actions,
		staged: [],
		unstaged: ['a.ts'],
		untracked: [],
		conflicts: [],
		...overrides,
	};
	const hook = renderHook(() => useScmMainCommit(params), { wrapper });
	const prefs = renderHook(() => useScmViewPrefs(), { wrapper }).result;
	return { hook, prefs, actions };
}

beforeEach(() => {
	// 每个用例先恢复默认偏好，避免模块级共享状态互相污染
	const reset = renderHook(() => useScmViewPrefs(), { wrapper });
	act(() => reset.result.current.reset());
	reset.unmount();
});

describe('useScmMainCommit 提交可用性', () => {
	it('仅有未暂存变更时提交按钮可用', () => {
		const { hook } = renderCommit();

		expect(hook.result.current.commitDisabled).toBe(false);
		expect(hook.result.current.smartCommitBlocked).toBe(true);
	});

	it('无任何变更时提交按钮禁用', () => {
		const { hook } = renderCommit({ unstaged: [], untracked: [] });

		expect(hook.result.current.commitDisabled).toBe(true);
	});

	it('仅有未跟踪变更时提交按钮可用', () => {
		const { hook } = renderCommit({ unstaged: [], untracked: ['new.ts'] });

		expect(hook.result.current.commitDisabled).toBe(false);
	});
});

describe('useScmMainCommit 智能提交提示', () => {
	it('下拉选择提交在无暂存且建议开启时打开提示', () => {
		const { hook, prefs } = renderCommit();
		act(() => prefs.current.setSuggestSmartCommit(true));

		act(() => {
			hook.result.current.handleSelectAction('commitPush');
		});

		expect(hook.result.current.smartCommitPrompt?.open).toBe(true);
	});

	it('建议关闭时下拉选择提交不静默全量暂存', () => {
		const { hook, prefs, actions } = renderCommit();
		act(() => prefs.current.setSuggestSmartCommit(false));

		act(() => {
			hook.result.current.handleSelectAction('commit');
		});

		expect(hook.result.current.smartCommitPrompt).toBeUndefined();
		expect(actions.commit).not.toHaveBeenCalled();
	});

	it('修补提交不触发智能提交提示', () => {
		const { hook, prefs, actions } = renderCommit();
		act(() => prefs.current.setSuggestSmartCommit(true));

		act(() => {
			hook.result.current.handleSelectAction('commitAmend');
		});

		expect(hook.result.current.smartCommitPrompt).toBeUndefined();
		expect(actions.commit).toHaveBeenCalledWith('', { amend: true }, false);
	});
});

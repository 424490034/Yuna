/**
 * useScmReferenceCommit 测试：无暂存变更时提交按钮可用与智能提交提示门禁。
 */

import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { useScmViewPrefs } from '../../../../../../../../agent-chat/src/hooks/useScmViewPrefs';
import type { ReferenceScmActions } from '../../../../../../../../agent-chat/src/components/sidebar/scm/scmGroupTypes';
import { useScmReferenceCommit, type ScmReferenceCommitParams } from '../../../../../../../../agent-chat/src/components/sidebar/scm/useScmReferenceCommit';

/** 包裹国际化 Provider */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 构造参考根写操作桩（仅覆盖提交相关入口） */
function makeActions() {
	return {
		commit: jest.fn(async () => true),
		push: jest.fn(async () => true),
		sync: jest.fn(async () => true),
	} as unknown as ReferenceScmActions;
}

/** 渲染参考根提交 hook */
function renderCommit(overrides: Partial<ScmReferenceCommitParams> = {}) {
	const actions = makeActions();
	const params: ScmReferenceCommitParams = {
		t: (key) => key,
		shell: undefined,
		rootKey: 'ref1',
		actions,
		paths: ['a.ts'],
		stagedCount: 0,
		busy: false,
		...overrides,
	};
	const hook = renderHook(() => useScmReferenceCommit(params), { wrapper });
	const prefs = renderHook(() => useScmViewPrefs(), { wrapper }).result;
	return { hook, prefs, actions };
}

beforeEach(() => {
	// 每个用例先恢复默认偏好，避免模块级共享状态互相污染
	const reset = renderHook(() => useScmViewPrefs(), { wrapper });
	act(() => reset.result.current.reset());
	reset.unmount();
});

describe('useScmReferenceCommit 提交可用性', () => {
	it('仅有未暂存变更时提交按钮可用', () => {
		const { hook } = renderCommit();

		expect(hook.result.current.commitDisabled).toBe(false);
		expect(hook.result.current.smartCommitBlocked).toBe(true);
	});

	it('无变更时提交按钮禁用', () => {
		const { hook } = renderCommit({ paths: [] });

		expect(hook.result.current.commitDisabled).toBe(true);
	});

	it('忙碌时提交按钮禁用', () => {
		const { hook } = renderCommit({ busy: true });

		expect(hook.result.current.commitDisabled).toBe(true);
	});
});

describe('useScmReferenceCommit 智能提交提示', () => {
	it('无暂存且建议开启时下拉选择提交打开提示', () => {
		const { hook, prefs } = renderCommit();
		act(() => prefs.current.setSuggestSmartCommit(true));

		act(() => {
			hook.result.current.handleSelectAction('commitSync');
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
		expect(actions.commit).toHaveBeenCalledWith('ref1', '', false, { amend: true });
	});
});

/**
 * useScmGraphActions 测试：打开提交变更优先多文件差异，缺省回落首个文件与补拉。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import type { GraphCommit } from '../../../../../../../../../agent-chat/src/types/scmGraph';
import type { GraphShell } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';
import { useScmGraphActions, type UseScmGraphActionsOptions } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/views/useScmGraphActions';

/** 测试提交 */
const COMMIT: GraphCommit = {
	hash: 'abc1234',
	parents: [],
	author: 'tester',
	date: 0,
	subject: 'demo',
	body: '',
	refs: [],
	isHead: false,
};

// i18n 包裹层
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 渲染动作 hook */
function renderActions(overrides: Partial<UseScmGraphActionsOptions> = {}) {
	const invoke = jest.fn(async (channel: string) => {
		if (channel === 'git:showCommit') {
			return { ok: true, files: [{ status: 'M', rel: 'fetched.ts' }] };
		}
		return { ok: true };
	});
	const options: UseScmGraphActionsOptions = {
		shell: { invoke } as unknown as GraphShell,
		rootKey: 'main',
		refreshGit: jest.fn(),
		onActionError: jest.fn(),
		onActionInfo: jest.fn(),
		onOpenCommitFile: jest.fn(),
		...overrides,
	};
	const hook = renderHook(() => useScmGraphActions(options), { wrapper });
	return { ...hook, options, invoke };
}

describe('useScmGraphActions 打开提交变更', () => {
	it('提供多文件差异回调时优先调用，且不再打开单文件', () => {
		const onOpenCommitDiff = jest.fn();
		const onOpenCommitFile = jest.fn();
		const { result } = renderActions({ onOpenCommitDiff, onOpenCommitFile });

		act(() => result.current.handlers.onOpenChanges(COMMIT, ['src/a.ts']));

		expect(onOpenCommitDiff).toHaveBeenCalledWith('abc1234', 'main');
		expect(onOpenCommitFile).not.toHaveBeenCalled();
	});

	it('未提供多文件差异回调时回落到首个已加载文件', () => {
		const onOpenCommitFile = jest.fn();
		const { result } = renderActions({ onOpenCommitFile });

		act(() => result.current.handlers.onOpenChanges(COMMIT, ['src/a.ts', 'src/b.ts']));

		expect(onOpenCommitFile).toHaveBeenCalledWith('src/a.ts', 'abc1234', 'main');
	});

	it('未加载文件时补拉提交详情并打开首个文件', async () => {
		const onOpenCommitFile = jest.fn();
		const { result, invoke } = renderActions({ onOpenCommitFile });

		act(() => result.current.handlers.onOpenChanges(COMMIT, []));

		await waitFor(() => expect(invoke).toHaveBeenCalledWith('git:showCommit', 'abc1234', 'main'));
		await waitFor(() => expect(onOpenCommitFile).toHaveBeenCalledWith('fetched.ts', 'abc1234', 'main'));
	});
});

/**
 * useScmCommitComposer 测试：一次性提交动作到提交选项的映射。
 */

import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { I18nProvider } from '../../../../i18n';
import { useScmCommitComposer, type ScmCommitComposerParams } from '../useScmCommitComposer';
import type { ScmCommitOnceAction } from '../types';

/** 包裹国际化 Provider */
function wrapper({ children }: { children: ReactNode }) {
	return <I18nProvider>{children}</I18nProvider>;
}

/** 渲染 composer 并返回提交桩 */
function renderComposer() {
	const commit = jest.fn(async () => true);
	const params: ScmCommitComposerParams = {
		shell: undefined,
		rootKey: 'main',
		changeCount: 1,
		buildMessage: () => 'auto message',
		commit,
	};
	const view = renderHook(() => useScmCommitComposer(params), { wrapper });
	return { ...view, commit };
}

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

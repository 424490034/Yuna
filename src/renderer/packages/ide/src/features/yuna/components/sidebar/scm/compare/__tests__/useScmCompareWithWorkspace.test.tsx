/**
 * useScmCompareWithWorkspace 测试：工作区差异取数与弹窗状态。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import { useScmCompareWithWorkspace } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/compare/useScmCompareWithWorkspace';

const t = createTranslate('zh-CN');

describe('useScmCompareWithWorkspace', () => {
	it('按根通道取工作区差异并暴露到弹窗', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '+next' }));
		const { result } = renderHook(() =>
			useScmCompareWithWorkspace({ shell: { invoke }, rootKey: 'ref1', t }),
		);

		act(() => result.current.openCompare('src/a.ts'));

		expect(invoke).toHaveBeenCalledWith('git:diffWorktree', { rel: 'src/a.ts' }, 'ref1');
		expect(result.current.modal.open).toBe(true);
		await waitFor(() => expect(result.current.modal.diff).toBe('+next'));
		expect(result.current.modal.loading).toBe(false);
	});

	it('二进制差异展示占位提示', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '', isBinary: true }));
		const { result } = renderHook(() =>
			useScmCompareWithWorkspace({ shell: { invoke }, rootKey: 'main', t }),
		);

		act(() => result.current.openCompare('bin.dat'));

		await waitFor(() => expect(result.current.modal.hint).toBe(t('app.gitBinary')));
		expect(result.current.modal.diff).toBe('');
	});

	it('失败响应展示错误提示', async () => {
		const invoke = jest.fn(async () => ({ ok: false, error: 'git failed' }));
		const { result } = renderHook(() =>
			useScmCompareWithWorkspace({ shell: { invoke }, rootKey: 'main', t }),
		);

		act(() => result.current.openCompare('a.ts'));

		await waitFor(() => expect(result.current.modal.hint).toBe('git failed'));
	});

	it('关闭后清空弹窗状态', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '+next' }));
		const { result } = renderHook(() =>
			useScmCompareWithWorkspace({ shell: { invoke }, rootKey: 'main', t }),
		);

		act(() => result.current.openCompare('a.ts'));
		await waitFor(() => expect(result.current.modal.diff).toBe('+next'));

		act(() => result.current.closeCompare());

		expect(result.current.modal.open).toBe(false);
		expect(result.current.modal.diff).toBe('');
	});
});

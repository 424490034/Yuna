/**
 * useScmStashView 测试：储藏差异取数、竞态防护与空差异提示。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../../agent-chat/src/i18n';
import { useScmStashView } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/hooks/useScmStashView';

const t = createTranslate('zh-CN');

describe('useScmStashView', () => {
	it('按根通道取储藏差异并暴露到弹窗', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '+added' }));
		const { result } = renderHook(() => useScmStashView({ shell: { invoke }, rootKey: 'ref1', t }));

		act(() => result.current.openStash({ index: 2, message: 'WIP' }));

		expect(invoke).toHaveBeenCalledWith('git:stashShow', { index: 2 }, 'ref1');
		expect(result.current.modal.open).toBe(true);
		expect(result.current.loading).toBe(true);
		await waitFor(() => expect(result.current.modal.diff).toBe('+added'));
		expect(result.current.modal.loading).toBe(false);
	});

	it('弹窗标题携带储藏序号与消息', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '+added' }));
		const { result } = renderHook(() => useScmStashView({ shell: { invoke }, rootKey: 'main', t }));

		act(() => result.current.openStash({ index: 0, message: 'WIP on main' }));

		expect(result.current.modal.title).toBe(t('scm.stashViewTitle', { index: 0, message: 'WIP on main' }));
	});

	it('空差异展示无内容提示', async () => {
		const invoke = jest.fn(async () => ({ ok: true, diff: '' }));
		const { result } = renderHook(() => useScmStashView({ shell: { invoke }, rootKey: 'main', t }));

		act(() => result.current.openStash({ index: 0, message: 'WIP' }));

		await waitFor(() => expect(result.current.modal.hint).toBe(t('scm.stashViewEmpty')));
		expect(result.current.modal.diff).toBe('');
	});

	it('失败响应展示错误提示', async () => {
		const invoke = jest.fn(async () => ({ ok: false, error: 'git failed' }));
		const { result } = renderHook(() => useScmStashView({ shell: { invoke }, rootKey: 'main', t }));

		act(() => result.current.openStash({ index: 1, message: 'WIP' }));

		await waitFor(() => expect(result.current.modal.hint).toBe('git failed'));
	});

	it('加载期间禁止重复触发', async () => {
		let release!: () => void;
		const invoke = jest.fn(
			() =>
				new Promise<{ ok: boolean; diff: string }>((resolve) => {
					release = () => resolve({ ok: true, diff: '+added' });
				}),
		);
		const { result } = renderHook(() => useScmStashView({ shell: { invoke }, rootKey: 'main', t }));

		act(() => result.current.openStash({ index: 0, message: 'first' }));
		act(() => result.current.openStash({ index: 1, message: 'second' }));

		expect(invoke).toHaveBeenCalledTimes(1);

		await act(async () => {
			release();
		});
		await waitFor(() => expect(result.current.loading).toBe(false));
		expect(result.current.target?.index).toBe(0);
	});

	it('关闭后清空弹窗状态并作废进行中的请求', async () => {
		let release!: () => void;
		const invoke = jest.fn(
			() =>
				new Promise<{ ok: boolean; diff: string }>((resolve) => {
					release = () => resolve({ ok: true, diff: '+added' });
				}),
		);
		const { result } = renderHook(() => useScmStashView({ shell: { invoke }, rootKey: 'main', t }));

		act(() => result.current.openStash({ index: 0, message: 'WIP' }));
		act(() => result.current.closeStash());

		expect(result.current.modal.open).toBe(false);

		await act(async () => {
			release();
		});
		expect(result.current.modal.diff).toBe('');
	});

	it('shell 缺失时不发起请求', () => {
		const invoke = jest.fn();
		const { result } = renderHook(() => useScmStashView({ shell: undefined, rootKey: 'main', t }));

		act(() => result.current.openStash({ index: 0, message: 'WIP' }));

		expect(invoke).not.toHaveBeenCalled();
		expect(result.current.modal.open).toBe(false);
	});
});

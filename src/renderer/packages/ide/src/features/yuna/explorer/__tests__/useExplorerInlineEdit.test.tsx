/**
 * useExplorerInlineEdit 单测 — 内联编辑状态机（新建/重命名共用，Enter 提交/Escape 取消/失败保持）。
 */

import { act, renderHook } from '@testing-library/react';
import { useExplorerInlineEdit } from '../../../../../../agent-chat/src/explorer/useExplorerInlineEdit';

describe('useExplorerInlineEdit 状态机', () => {
	/** 提交回调桩 */
	const onCommitNew = jest.fn().mockResolvedValue(true);
	/** 重命名回调桩 */
	const onCommitRename = jest.fn().mockResolvedValue(true);

	/** 渲染 hook（每用例新桩；siblingNames 注入同级名集合供冲突校验） */
	function render(siblingNames: string[] = []) {
		onCommitNew.mockClear().mockResolvedValue(true);
		onCommitRename.mockClear().mockResolvedValue(true);
		return renderHook(() =>
			useExplorerInlineEdit({
				onCommitNew,
				onCommitRename,
				getSiblingNames: () => new Set(siblingNames),
			}),
		);
	}

	it('begin new-file：edit 为 new-file 态且 draftName 为空串', () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'new-file', parentRel: 'src' });
		});
		expect(result.current.edit).toEqual({ rootKey: 'rk', kind: 'new-file', parentRel: 'src' });
		expect(result.current.draftName).toBe('');
	});

	it('begin rename：draftName 取 initial', () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'rename', rel: 'src/a.ts', isDir: false, initial: 'a.ts' });
		});
		expect(result.current.edit).toEqual({ rootKey: 'rk', kind: 'rename', rel: 'src/a.ts', isDir: false, initial: 'a.ts' });
		expect(result.current.draftName).toBe('a.ts');
	});

	it('setDraftName 更新草稿名', () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'new-file', parentRel: '' });
			result.current.setDraftName('n.ts');
		});
		expect(result.current.draftName).toBe('n.ts');
	});

	it('commit rename 成功：onCommitRename 被调（trim 后的名字）且 edit 清空', async () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'rename', rel: 'a.ts', isDir: false, initial: 'a.ts' });
			result.current.setDraftName('  b.ts  ');
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitRename).toHaveBeenCalledWith('rk', 'a.ts', false, 'b.ts');
		expect(result.current.edit).toBeNull();
	});

	it('commit new 成功：onCommitNew 被调（parentRel/kind）且 edit 清空', async () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'new-dir', parentRel: 'src' });
			result.current.setDraftName('lib');
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitNew).toHaveBeenCalledWith('rk', 'src', 'lib', 'dir');
		expect(result.current.edit).toBeNull();
	});

	it('commit 失败（false）：edit 保留可重试', async () => {
		const { result } = render();
		// render() 重置桩后再注入失败返回
		onCommitRename.mockResolvedValue(false);
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'rename', rel: 'a.ts', isDir: false, initial: 'a.ts' });
			result.current.setDraftName('b.ts');
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitRename).toHaveBeenCalled();
		expect(result.current.edit).not.toBeNull();
	});

	it('空名 commit：设置必填名错误文案且不调回调', async () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'new-file', parentRel: '' });
			result.current.setDraftName('   ');
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitNew).not.toHaveBeenCalled();
		expect(result.current.errorMessage).toBe('A file or folder name must be provided.');
	});

	it('cancel：edit 清空且 errorMessage 清空', () => {
		const { result } = render();
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'new-file', parentRel: '' });
			result.current.setDraftName('   ');
		});
		act(() => {
			result.current.cancel();
		});
		expect(result.current.edit).toBeNull();
		expect(result.current.errorMessage).toBeNull();
	});

	it('commit new 冲突：同级同名显示 already exists 文案且不调回调', async () => {
		const { result } = render(['package.json']);
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'new-file', parentRel: '' });
			result.current.setDraftName('package.json');
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitNew).not.toHaveBeenCalled();
		expect(result.current.errorMessage).toBe(
			'A file or folder **package.json** already exists at this location. Please choose a different name.',
		);
		expect(result.current.edit).not.toBeNull();
	});

	it('commit rename 保留原名：直接关闭编辑且不调回调', async () => {
		const { result } = render(['a.ts']);
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'rename', rel: 'a.ts', isDir: false, initial: 'a.ts' });
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitRename).not.toHaveBeenCalled();
		expect(result.current.edit).toBeNull();
		expect(result.current.errorMessage).toBeNull();
	});

	it('commit rename 冲突：改为同级已存在名显示冲突文案且不调回调', async () => {
		const { result } = render(['a.ts', 'b.ts']);
		act(() => {
			result.current.begin({ rootKey: 'rk', kind: 'rename', rel: 'a.ts', isDir: false, initial: 'a.ts' });
			result.current.setDraftName('b.ts');
		});
		await act(async () => {
			result.current.commit();
		});
		expect(onCommitRename).not.toHaveBeenCalled();
		expect(result.current.errorMessage).toBe(
			'A file or folder **b.ts** already exists at this location. Please choose a different name.',
		);
		expect(result.current.edit).not.toBeNull();
	});
});

/**
 * ExplorerInlineInput F2 三态选段测试 — 文件：主名段 → 全名 → 扩展名段循环；目录：全选且不响应 F2。
 */

import { fireEvent, render } from '@testing-library/react';
import type { RefObject } from 'react';
import { ExplorerInlineInput } from '../../../../../../agent-chat/src/explorer/components/ExplorerInlineInput';
import type { useExplorerInlineEdit } from '../../../../../../agent-chat/src/explorer/useExplorerInlineEdit';

/** 构造 inline 编辑状态桩（默认文件重命名） */
function makeState(over: Partial<ReturnType<typeof useExplorerInlineEdit>> = {}): ReturnType<typeof useExplorerInlineEdit> {
	/** 输入框引用桩（组件挂载时写入真实元素） */
	const inputRef = { current: null } as RefObject<HTMLInputElement | null>;
	return {
		edit: { kind: 'rename', rel: 'a.ts', isDir: false, initial: 'a.ts', rootKey: 'main' },
		begin: jest.fn(),
		cancel: jest.fn(),
		commit: jest.fn(),
		inputRef,
		errorMessage: null,
		draftName: 'a.ts',
		setDraftName: jest.fn(),
		...over,
	};
}

describe('ExplorerInlineInput F2 三态选段', () => {
	it('文件：主名段 → 全名 → 扩展名段 → 主名段', () => {
		const state = makeState();
		const { getByRole } = render(<ExplorerInlineInput state={state} depth={1} />);
		const input = getByRole('textbox') as HTMLInputElement;
		// 挂载初值：主名段（不含扩展名）
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, 1]);
		fireEvent.keyDown(input, { key: 'F2' });
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
		fireEvent.keyDown(input, { key: 'F2' });
		expect([input.selectionStart, input.selectionEnd]).toEqual([2, 4]);
		fireEvent.keyDown(input, { key: 'F2' });
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, 1]);
	});

	it('目录：挂载即全选，F2 不改变选择', () => {
		const state = makeState({
			edit: { kind: 'rename', rel: 'folder', isDir: true, initial: 'folder', rootKey: 'main' },
			draftName: 'folder',
		});
		const { getByRole } = render(<ExplorerInlineInput state={state} depth={1} />);
		const input = getByRole('textbox') as HTMLInputElement;
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, 6]);
		fireEvent.keyDown(input, { key: 'F2' });
		expect([input.selectionStart, input.selectionEnd]).toEqual([0, 6]);
	});
});

/**
 * ExplorerInlineInput 失焦语义测试 — 滚动离开（虚拟列表卸载）按 Enter 提交，Esc 显式取消。
 */

import { fireEvent, render } from '@testing-library/react';
import type { RefObject } from 'react';
import { ExplorerInlineInput } from '../../../../../../agent-chat/src/explorer/components/ExplorerInlineInput';
import type { useExplorerInlineEdit } from '../../../../../../agent-chat/src/explorer/useExplorerInlineEdit';

/** 构造 inline 编辑状态桩 */
function makeState(over: Partial<ReturnType<typeof useExplorerInlineEdit>> = {}): ReturnType<typeof useExplorerInlineEdit> {
	/** 输入框引用桩（组件挂载时会写入真实元素） */
	const inputRef = { current: null } as RefObject<HTMLInputElement | null>;
	return {
		edit: { kind: 'rename', rel: 'a.ts', isDir: false, initial: 'a.ts', rootKey: 'main' },
		begin: jest.fn(),
		cancel: jest.fn(),
		commit: jest.fn(),
		inputRef,
		errorMessage: null,
		draftName: 'b.ts',
		setDraftName: jest.fn(),
		...over,
	};
}

describe('ExplorerInlineInput 失焦语义', () => {
	it('滚动离开（卸载）提交而非取消', () => {
		const state = makeState();
		const { unmount, getByRole } = render(<ExplorerInlineInput state={state} depth={1} />);
		const input = getByRole('textbox') as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'b.ts' } });
		unmount();
		expect(state.commit).toHaveBeenCalledTimes(1);
		expect(state.cancel).not.toHaveBeenCalled();
	});

	it('Esc 显式取消后，卸载失焦不再提交', () => {
		const state = makeState();
		const { unmount, getByRole } = render(<ExplorerInlineInput state={state} depth={1} />);
		const input = getByRole('textbox') as HTMLInputElement;
		fireEvent.change(input, { target: { value: 'b.ts' } });
		fireEvent.keyDown(input, { key: 'Escape' });
		expect(state.cancel).toHaveBeenCalledTimes(1);
		unmount();
		expect(state.commit).not.toHaveBeenCalled();
	});
});

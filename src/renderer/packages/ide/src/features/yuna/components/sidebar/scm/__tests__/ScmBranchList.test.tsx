/**
 * ScmBranchList 测试：新建分支输入聚焦信号与信号清除。
 */

import { render } from '@testing-library/react';
import { ScmBranchList, type ScmBranchListProps } from '../ScmBranchList';

/** 构造分支列表属性 */
function makeProps(overrides: Partial<ScmBranchListProps> = {}): ScmBranchListProps {
	return {
		branches: ['main', 'dev'],
		current: 'main',
		renaming: null,
		newDraft: '',
		newPlaceholder: '新建分支',
		onCheckout: jest.fn(),
		onContextMenu: jest.fn(),
		onRenameChange: jest.fn(),
		onRenameSubmit: jest.fn(),
		onRenameCancel: jest.fn(),
		onNewDraftChange: jest.fn(),
		onNewSubmit: jest.fn(),
		...overrides,
	};
}

describe('ScmBranchList 新建分支聚焦', () => {
	it('聚焦信号到达时聚焦新建分支输入并通知清除信号', () => {
		const onNewFocused = jest.fn();
		const { container } = render(
			<ScmBranchList {...makeProps({ focusNewToken: 1, onNewFocused })} />,
		);
		const input = container.querySelector('input[placeholder="新建分支"]') as HTMLInputElement;

		expect(document.activeElement).toBe(input);
		expect(onNewFocused).toHaveBeenCalledTimes(1);
	});

	it('信号为 0 时不抢占焦点', () => {
		const onNewFocused = jest.fn();
		const { container } = render(
			<ScmBranchList {...makeProps({ focusNewToken: 0, onNewFocused })} />,
		);
		const input = container.querySelector('input[placeholder="新建分支"]') as HTMLInputElement;

		expect(document.activeElement).not.toBe(input);
		expect(onNewFocused).not.toHaveBeenCalled();
	});

	it('信号数值变化时重新聚焦', () => {
		const onNewFocused = jest.fn();
		const { container, rerender } = render(
			<ScmBranchList {...makeProps({ focusNewToken: 0, onNewFocused })} />,
		);
		const input = container.querySelector('input[placeholder="新建分支"]') as HTMLInputElement;
		expect(document.activeElement).not.toBe(input);

		rerender(<ScmBranchList {...makeProps({ focusNewToken: 2, onNewFocused })} />);

		expect(document.activeElement).toBe(input);
		expect(onNewFocused).toHaveBeenCalledTimes(1);
	});
});

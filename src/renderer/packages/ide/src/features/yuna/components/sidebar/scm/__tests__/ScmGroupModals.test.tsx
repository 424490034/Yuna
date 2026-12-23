/**
 * ScmGroupModals 测试：确认弹窗按钮文案不插入空格。
 */

import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import { ScmGroupModals, type ScmConfirmModalState } from '../../../../../../../../agent-chat/src/components/sidebar/scm/ScmGroupModals';

/** 构造确认弹窗状态 */
function makeState(overrides: Partial<ScmConfirmModalState> = {}): ScmConfirmModalState {
	return {
		open: true,
		title: '确认丢弃',
		body: '确认要丢弃该文件的修改吗？',
		busy: false,
		onOk: jest.fn(),
		onCancel: jest.fn(),
		...overrides,
	};
}

/** 窗口根容器（弹窗挂载目标） */
let root: HTMLDivElement;

// 每个用例挂载独立根容器
beforeEach(() => {
	root = document.createElement('div');
	root.id = 'root';
	document.body.appendChild(root);
});

// 用例结束清理根容器
afterEach(() => {
	root.remove();
});

describe('ScmGroupModals 弹窗按钮文案', () => {
	it('危险确认弹窗渲染「取消」「确认」且无空格', async () => {
		render(
			<I18nProvider>
				<ScmGroupModals danger={makeState()} />
			</I18nProvider>,
		);

		const cancelButton = await screen.findByRole('button', { name: '取消' });
		const okButton = await screen.findByRole('button', { name: '确认' });

		expect(cancelButton).toHaveTextContent(/^取消$/);
		expect(okButton).toHaveTextContent(/^确认$/);
		expect(screen.queryByText('取 消')).toBeNull();
		expect(screen.queryByText('确 认')).toBeNull();
	});

	it('自定义确认文案「确定」无空格', async () => {
		render(
			<I18nProvider>
				<ScmGroupModals danger={makeState({ okText: '确定' })} />
			</I18nProvider>,
		);

		const okButton = await screen.findByRole('button', { name: '确定' });

		expect(okButton).toHaveTextContent(/^确定$/);
		expect(screen.queryByText('确 定')).toBeNull();
	});
});

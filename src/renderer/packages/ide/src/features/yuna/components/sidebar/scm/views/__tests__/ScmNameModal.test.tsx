/**
 * ScmNameModal 测试：名称弹窗按钮文案不插入空格。
 */

import { render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../i18n';
import { ScmNameModal } from '../ScmNameModal';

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

describe('ScmNameModal 弹窗按钮文案', () => {
	it('默认渲染「取消」「确认」且无空格', async () => {
		render(
			<I18nProvider>
				<ScmNameModal
					open
					title="新建分支"
					namePlaceholder="分支名称"
					onCancel={jest.fn()}
					onSubmit={jest.fn()}
				/>
			</I18nProvider>,
		);

		const cancelButton = await screen.findByRole('button', { name: '取消' });
		const okButton = await screen.findByRole('button', { name: '确认' });

		expect(cancelButton).toHaveTextContent(/^取消$/);
		expect(okButton).toHaveTextContent(/^确认$/);
		expect(screen.queryByText('取 消')).toBeNull();
		expect(screen.queryByText('确 认')).toBeNull();
	});

	it('自定义提交文案「确定」无空格', async () => {
		render(
			<I18nProvider>
				<ScmNameModal
					open
					title="新建标签"
					namePlaceholder="标签名称"
					okText="确定"
					onCancel={jest.fn()}
					onSubmit={jest.fn()}
				/>
			</I18nProvider>,
		);

		const okButton = await screen.findByRole('button', { name: '确定' });

		expect(okButton).toHaveTextContent(/^确定$/);
		expect(screen.queryByText('确 定')).toBeNull();
	});
});

/**
 * ScmNameModal 测试：名称弹窗按钮文案不插入空格与初始名称草稿。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { ScmNameModal } from '../../../../../../../../../agent-chat/src/components/sidebar/scm/views/ScmNameModal';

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

describe('ScmNameModal 初始名称', () => {
	it('打开时以初始名称作为草稿', () => {
		render(
			<I18nProvider>
				<ScmNameModal
					open
					title="重命名分支"
					namePlaceholder="分支名称"
					initialName="dev"
					onCancel={jest.fn()}
					onSubmit={jest.fn()}
				/>
			</I18nProvider>,
		);

		const input = screen.getByPlaceholderText('分支名称') as HTMLInputElement;

		expect(input.value).toBe('dev');
	});

	it('名称与初始名相同时禁用确认，修改后放行', async () => {
		const onSubmit = jest.fn();
		render(
			<I18nProvider>
				<ScmNameModal
					open
					title="重命名分支"
					namePlaceholder="分支名称"
					initialName="dev"
					onCancel={jest.fn()}
					onSubmit={onSubmit}
				/>
			</I18nProvider>,
		);

		const input = screen.getByPlaceholderText('分支名称');
		const okButton = await screen.findByRole('button', { name: '确认' });

		// 未改名时确认按钮禁用且不触发提交
		expect(okButton).toBeDisabled();
		fireEvent.click(okButton);
		expect(onSubmit).not.toHaveBeenCalled();

		// 改名后确认可用并回传新名
		fireEvent.change(input, { target: { value: 'dev2' } });
		expect(okButton).toBeEnabled();
		fireEvent.click(okButton);
		expect(onSubmit).toHaveBeenCalledWith({ name: 'dev2', message: '' });
	});
});

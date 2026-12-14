// 输入区测试：发送与停止 loading、Enter 发送、模型选择、附件选择与斜杠提示
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Composer } from '../Composer';
import type { ChatUiT } from '../types';

/** 文案注入替身：直接返回缺省文案 */
const t: ChatUiT = (_key, fallback) => fallback;

describe('Composer', () => {
	it('发送期间发送按钮保持 loading', async () => {
		let resolveSend: () => void = () => undefined;
		const onSend = jest.fn(
			() =>
				new Promise<void>((resolve) => {
					resolveSend = resolve;
				}),
		);
		render(<Composer t={t} value="你好" onChange={jest.fn()} onSend={onSend} />);
		const sendBtn = screen.getByRole('button', { name: '发送' });
		fireEvent.click(sendBtn);
		await waitFor(() => expect(onSend).toHaveBeenCalledWith('你好'));
		expect(sendBtn).toHaveAttribute('aria-busy', 'true');
		await act(async () => {
			resolveSend();
		});
		await waitFor(() => expect(sendBtn).not.toHaveAttribute('aria-busy'));
	});

	it('Enter 发送、Shift+Enter 不发送', async () => {
		const onSend = jest.fn(() => Promise.resolve());
		render(<Composer t={t} value="回车发送" onChange={jest.fn()} onSend={onSend} />);
		const textarea = screen.getByRole('textbox');
		fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
		expect(onSend).not.toHaveBeenCalled();
		fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
		await waitFor(() => expect(onSend).toHaveBeenCalledWith('回车发送'));
	});

	it('生成中显示停止按钮并回调停止', async () => {
		let resolveStop: () => void = () => undefined;
		const onStop = jest.fn(
			() =>
				new Promise<void>((resolve) => {
					resolveStop = resolve;
				}),
		);
		render(<Composer t={t} value="" onChange={jest.fn()} onSend={jest.fn()} onStop={onStop} streaming />);
		const stopBtn = screen.getByRole('button', { name: '停止生成' });
		fireEvent.click(stopBtn);
		await waitFor(() => expect(onStop).toHaveBeenCalledTimes(1));
		expect(stopBtn).toHaveAttribute('aria-busy', 'true');
		await act(async () => {
			resolveStop();
		});
		await waitFor(() => expect(stopBtn).not.toHaveAttribute('aria-busy'));
	});

	it('选择模型后回调并关闭浮层', () => {
		const onSelectModel = jest.fn();
		render(
			<Composer
				t={t}
				value=""
				onChange={jest.fn()}
				onSend={jest.fn()}
				models={[
					{ id: 'm1', label: '模型甲' },
					{ id: 'm2', label: '模型乙' },
				]}
				onSelectModel={onSelectModel}
			/>,
		);
		fireEvent.click(screen.getByRole('button', { name: '选择模型' }));
		const option = screen.getByRole('option', { name: /模型甲/ });
		fireEvent.click(option);
		expect(onSelectModel).toHaveBeenCalledWith({ id: 'm1', label: '模型甲' });
		expect(screen.queryByRole('listbox')).toBeNull();
	});

	it('点击加号触发附件选择，点击移除回调附件 id', () => {
		const onPickImages = jest.fn();
		const onRemoveAttachment = jest.fn();
		render(
			<Composer
				t={t}
				value=""
				onChange={jest.fn()}
				onSend={jest.fn()}
				onPickImages={onPickImages}
				attachments={[{ id: 'a1', name: '截图.png', kind: 'image', thumbnailUrl: 'data:image/png;base64,x' }]}
				onRemoveAttachment={onRemoveAttachment}
			/>,
		);
		fireEvent.click(screen.getByRole('button', { name: '添加附件' }));
		expect(onPickImages).toHaveBeenCalledTimes(1);
		fireEvent.click(screen.getByRole('button', { name: '移除附件' }));
		expect(onRemoveAttachment).toHaveBeenCalledWith('a1');
	});

	it('斜杠输入展示命令提示并回填命令名', () => {
		const onChange = jest.fn();
		render(
			<Composer
				t={t}
				value="/mo"
				onChange={onChange}
				onSend={jest.fn()}
				slashCommands={[{ name: '/model', description: '切换模型' }]}
			/>,
		);
		const item = screen.getByRole('button', { name: /\/model/ });
		fireEvent.click(item);
		expect(onChange).toHaveBeenCalledWith('/model ');
	});
});

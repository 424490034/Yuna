/**
 * 群聊消息输入：输入法组合期间 Enter 不发送
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { MessageInput } from '../MessageInput';

describe('MessageInput 组合输入门控', () => {
	it('组合输入中的 Enter 不发送，组合结束后的 Enter 正常发送', () => {
		const onSend = jest.fn();
		render(<MessageInput onSend={onSend} />);
		const textarea = screen.getByRole('textbox');

		fireEvent.change(textarea, { target: { value: '你好' } });
		fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
		expect(onSend).not.toHaveBeenCalled();

		fireEvent.keyDown(textarea, { key: 'Enter' });
		expect(onSend).toHaveBeenCalledWith('你好', null, []);
	});
});

// info 审批卡拒绝说明与键位防误触测试：草稿主操作、消息回传、500ms 内忽略键位、会话范围不变

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/ToolApprovalCard';
import { APPROVAL_SHORTCUT_ARM_MS } from '../../../../../../../agent-chat/src/utils/toolApprovalInteraction';

// info jsdom 未实现 scrollIntoView，审批卡挂载 effect 需 stub
Element.prototype.scrollIntoView = () => {};

/** 审批卡标签 */
const labels = {
	title: '允许执行此操作？',
	allowLabel: '允许',
	denyLabel: '拒绝',
};

/** 构造审批载荷 */
function makeApproval(): ToolApprovalPayload {
	return { approvalId: 'ta:t1:1:0', toolName: 'write_file', path: 'a.txt' };
}

/** 冲刷回写 Promise 的微任务，避免 act 警告 */
async function flushAction(): Promise<void> {
	await act(async () => {
		await Promise.resolve();
	});
}

describe('ToolApprovalInlineCard 拒绝说明与键位', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('草稿非空时主操作变为「拒绝并发送」并回传说明', async () => {
		const onDeny = jest.fn();
		const onDenyWithMessage = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={() => undefined}
					onDeny={onDeny}
					onDenyWithMessage={onDenyWithMessage}
				/>
			</I18nProvider>,
		);
		fireEvent.change(screen.getByPlaceholderText(/拒绝说明/), {
			target: { value: '不要改这个文件' },
		});
		expect(screen.getByText('拒绝并发送')).toBeTruthy();
		fireEvent.click(screen.getByText('拒绝并发送'));
		await flushAction();
		expect(onDenyWithMessage).toHaveBeenCalledWith('不要改这个文件');
		expect(onDeny).not.toHaveBeenCalled();
	});

	it('挂载后 500ms 内 Enter 与允许快捷键无效', async () => {
		const onAllow = jest.fn();
		const onDeny = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={onAllow}
					onDeny={onDeny}
				/>
			</I18nProvider>,
		);
		fireEvent.keyDown(window, { key: 'Enter' });
		fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
		expect(onAllow).not.toHaveBeenCalled();
		expect(onDeny).not.toHaveBeenCalled();
		act(() => {
			jest.advanceTimersByTime(APPROVAL_SHORTCUT_ARM_MS);
		});
		fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
		await flushAction();
		expect(onAllow).toHaveBeenCalledTimes(1);
	});

	it('说明草稿内 Enter 在保护窗口后才拒绝并发送', async () => {
		const onDenyWithMessage = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={() => undefined}
					onDeny={() => undefined}
					onDenyWithMessage={onDenyWithMessage}
				/>
			</I18nProvider>,
		);
		const field = screen.getByPlaceholderText(/拒绝说明/);
		fireEvent.change(field, { target: { value: '换个方案' } });
		fireEvent.keyDown(field, { key: 'Enter' });
		expect(onDenyWithMessage).not.toHaveBeenCalled();
		act(() => {
			jest.advanceTimersByTime(APPROVAL_SHORTCUT_ARM_MS);
		});
		fireEvent.keyDown(field, { key: 'Enter' });
		await flushAction();
		expect(onDenyWithMessage).toHaveBeenCalledWith('换个方案');
	});

	it('勾选会话范围后允许快捷键仍携带 scope=session', async () => {
		const onAllow = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={onAllow}
					onDeny={() => undefined}
				/>
			</I18nProvider>,
		);
		fireEvent.click(screen.getByText('本会话内同类操作不再询问'));
		act(() => {
			jest.advanceTimersByTime(APPROVAL_SHORTCUT_ARM_MS);
		});
		fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
		await flushAction();
		expect(onAllow).toHaveBeenCalledWith('session');
	});
});

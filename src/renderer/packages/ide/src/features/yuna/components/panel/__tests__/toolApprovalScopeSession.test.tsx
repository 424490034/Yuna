/**
 * ToolApprovalInlineCard 会话范围审批测试：
 * 勾选「本会话内同类操作不再询问」后点允许携带 scope=session；
 * 未勾选时不携带 scope；载荷变更重置勾选。
 */
import { act, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/ToolApprovalCard';

// info jsdom 未实现 scrollIntoView，审批卡挂载 effect 需 stub
Element.prototype.scrollIntoView = () => {};

/** 构造工具审批 payload 基线 */
function makeApproval(overrides: Partial<ToolApprovalPayload> = {}): ToolApprovalPayload {
	return {
		approvalId: 'ta:t1:1:0',
		toolName: 'run_command',
		command: 'pnpm test',
		...overrides,
	};
}

/** 审批卡标签（onAllow 单独注入便于断言） */
const labels = {
	onDeny: () => undefined,
	title: '允许执行此操作？',
	allowLabel: '允许',
	denyLabel: '拒绝',
};

describe('ToolApprovalInlineCard 会话范围', () => {
	it('默认未勾选：允许回调不携带 scope', async () => {
		const onAllow = jest.fn();
		const { getByText } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} onAllow={onAllow} payload={makeApproval()} />
			</I18nProvider>,
		);
		// info 允许操作异步复位回写门闩，需在 act 内等待微任务收敛
		await act(async () => {
			fireEvent.click(getByText('允许'));
		});
		expect(onAllow).toHaveBeenCalledTimes(1);
		expect(onAllow).toHaveBeenCalledWith(undefined);
	});

	it('勾选会话范围后允许：回调携带 scope=session', async () => {
		const onAllow = jest.fn();
		const { container, getByText } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} onAllow={onAllow} payload={makeApproval()} />
			</I18nProvider>,
		);
		const checkbox = container.querySelector('input[type="checkbox"]');
		expect(checkbox).not.toBeNull();
		expect((checkbox as HTMLInputElement).checked).toBe(false);
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		expect((checkbox as HTMLInputElement).checked).toBe(true);
		await act(async () => {
			fireEvent.click(getByText('允许'));
		});
		expect(onAllow).toHaveBeenCalledWith('session');
	});

	it('再次点击取消勾选：允许回调回到不携带 scope', async () => {
		const onAllow = jest.fn();
		const { container, getByText } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} onAllow={onAllow} payload={makeApproval()} />
			</I18nProvider>,
		);
		const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		expect(checkbox.checked).toBe(false);
		await act(async () => {
			fireEvent.click(getByText('允许'));
		});
		expect(onAllow).toHaveBeenCalledWith(undefined);
	});

	it('载荷变更重置勾选（新审批卡不继承上一张卡的会话范围）', async () => {
		const onAllow = jest.fn();
		const { container, getByText, rerender } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} onAllow={onAllow} payload={makeApproval()} />
			</I18nProvider>,
		);
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		const checkbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
		expect(checkbox.checked).toBe(true);
		rerender(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					onAllow={onAllow}
					payload={makeApproval({ approvalId: 'ta:t1:2:0' })}
				/>
			</I18nProvider>,
		);
		const nextCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
		expect(nextCheckbox.checked).toBe(false);
		await act(async () => {
			fireEvent.click(getByText('允许'));
		});
		expect(onAllow).toHaveBeenCalledWith(undefined);
	});
});

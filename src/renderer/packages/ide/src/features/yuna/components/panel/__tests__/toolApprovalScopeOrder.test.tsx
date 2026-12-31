/**
 * ToolApprovalInlineCard 审批作用域与操作顺序测试：
 * 按钮顺序为「允许 → 允许始终 → 拒绝」；按钮不再展示单次/始终等作用域徽标文案，
 * 允许作用域由上方会话复选框决定并在「单次/本会话」间切换回调参数；
 * 始终允许按钮不携带会话作用域，二者互不混用。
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

/** 审批卡文案（始终允许由用例按需注入回调） */
const labels = {
	title: '允许执行此操作？',
	allowLabel: '允许',
	denyLabel: '拒绝',
	allowAlwaysLabel: '允许',
};

/** 判断元素是否含指定 class 令牌（避免 --allow 命中 --allow-always） */
function hasClassToken(className: string, token: string): boolean {
	return className.split(/\s+/).includes(token);
}

describe('ToolApprovalInlineCard 作用域与顺序', () => {
	it('按钮顺序为「允许 → 允许始终 → 拒绝」', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={() => undefined}
					onDeny={() => undefined}
					onAllowAlways={() => undefined}
				/>
			</I18nProvider>,
		);
		const buttons = Array.from(
			container.querySelectorAll<HTMLButtonElement>('.ref-tool-approval-inline-actions .ref-tool-approval-btn'),
		);
		const classNames = buttons.map((button) => button.className);
		const allowIndex = classNames.findIndex((name) =>
			hasClassToken(name, 'ref-tool-approval-btn--allow'),
		);
		const alwaysIndex = classNames.findIndex((name) =>
			hasClassToken(name, 'ref-tool-approval-btn--allow-always'),
		);
		const denyIndex = classNames.findIndex((name) =>
			hasClassToken(name, 'ref-tool-approval-btn--deny'),
		);
		expect(allowIndex).toBeGreaterThanOrEqual(0);
		expect(alwaysIndex).toBeGreaterThan(allowIndex);
		expect(denyIndex).toBeGreaterThan(alwaysIndex);
	});

	it('允许按钮不展示作用域徽标文案，勾选会话只切换回调作用域', () => {
		const { container, getByText } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={() => undefined}
					onDeny={() => undefined}
					onAllowAlways={() => undefined}
				/>
			</I18nProvider>,
		);
		const allowButton = container.querySelector<HTMLButtonElement>(
			'.ref-tool-approval-btn--allow',
		);
		expect(allowButton?.textContent).not.toContain('单次');
		expect(allowButton?.textContent).not.toContain('本会话');
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		expect(container.querySelector('.ref-approval-scope-chip')).toBeNull();
		expect(container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow')?.textContent).not.toContain(
			'单次',
		);
		expect(container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow')?.textContent).not.toContain(
			'本会话',
		);
	});

	it('允许始终不携带会话作用域：勾选会话后点击不变更允许回调', async () => {
		const onAllow = jest.fn();
		const onAllowAlways = jest.fn();
		const { container, getByText } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={onAllow}
					onDeny={() => undefined}
					onAllowAlways={onAllowAlways}
				/>
			</I18nProvider>,
		);
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		const alwaysButton = container.querySelector<HTMLButtonElement>(
			'.ref-tool-approval-btn--allow-always',
		);
		expect(alwaysButton).not.toBeNull();
		await act(async () => {
			fireEvent.click(alwaysButton as HTMLButtonElement);
		});
		expect(onAllowAlways).toHaveBeenCalledTimes(1);
		expect(onAllow).not.toHaveBeenCalled();
	});

	it('勾选会话后点击允许携带 session，且不触发始终允许', async () => {
		const onAllow = jest.fn();
		const onAllowAlways = jest.fn();
		const { container, getByText } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={onAllow}
					onDeny={() => undefined}
					onAllowAlways={onAllowAlways}
				/>
			</I18nProvider>,
		);
		fireEvent.click(getByText('本会话内同类操作不再询问'));
		const allowButton = container.querySelector<HTMLButtonElement>(
			'.ref-tool-approval-btn--allow',
		);
		await act(async () => {
			fireEvent.click(allowButton as HTMLButtonElement);
		});
		expect(onAllow).toHaveBeenCalledWith('session');
		expect(onAllowAlways).not.toHaveBeenCalled();
	});
});

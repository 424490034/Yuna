/**
 * ToolApprovalInlineCard 动作摘要测试：能力工具的可读动作摘要优先展示
 *
 * 覆盖：detail 存在时展示 detail；缺省时回退到命令/路径/工具名
 */
import { render } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/ToolApprovalCard';

// info jsdom 未实现 scrollIntoView，审批卡挂载 effect 需 stub
Element.prototype.scrollIntoView = () => {};

/** 构造工具审批 payload 基线 */
function makeApproval(overrides: Partial<ToolApprovalPayload> = {}): ToolApprovalPayload {
	return {
		approvalId: 'ta:t1:1:0',
		toolName: 'computer',
		...overrides,
	};
}

/** 审批卡标签 */
const labels = {
	onAllow: () => undefined,
	onDeny: () => undefined,
	title: '允许执行此操作？',
	allowLabel: '允许',
	denyLabel: '拒绝',
};

describe('ToolApprovalInlineCard 动作摘要', () => {
	it('detail 存在时展示可读动作摘要', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} payload={makeApproval({ detail: '点击' })} />
			</I18nProvider>,
		);
		const body = container.querySelector('.ref-tool-approval-inline-body');
		expect(body?.textContent).toBe('点击');
	});

	it('缺省 detail 时回退到工具名', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} payload={makeApproval()} />
			</I18nProvider>,
		);
		const body = container.querySelector('.ref-tool-approval-inline-body');
		expect(body?.textContent).toBe('computer');
	});

	it('缺省 detail 时回退到命令正文（shell 类工具）', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval({ toolName: 'run_command', command: 'pnpm test' })}
				/>
			</I18nProvider>,
		);
		const body = container.querySelector('.ref-tool-approval-inline-body');
		expect(body?.textContent).toBe('pnpm test');
	});
});

// info 审批卡空闲超时测试：倒计时可见、超时自动拒绝并展示原因、关闭后不拒绝、高风险不参与

import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/ToolApprovalCard';

// info jsdom 未实现 scrollIntoView，审批卡挂载 effect 需 stub
Element.prototype.scrollIntoView = () => {};

/** 审批卡标签 */
const labels = {
	title: '允许执行此操作？',
	allowLabel: '允许',
	denyLabel: '拒绝',
};

/** 构造审批载荷 */
function makeApproval(overrides: Partial<ToolApprovalPayload> = {}): ToolApprovalPayload {
	return { approvalId: 'ta:t1:1:0', toolName: 'write_file', path: 'a.txt', ...overrides };
}

/** 冲刷回写 Promise 的微任务，避免 act 警告 */
async function flushAction(): Promise<void> {
	await act(async () => {
		await Promise.resolve();
	});
}

describe('ToolApprovalInlineCard 空闲超时', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2026-01-01T00:00:00Z'));
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('开启后展示倒计时，超时自动拒绝且原因可见', async () => {
		const onDeny = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={() => undefined}
					onDeny={onDeny}
					idleTimeoutMs={5000}
				/>
			</I18nProvider>,
		);
		expect(screen.getByText('5 秒后自动拒绝')).toBeTruthy();
		act(() => {
			jest.advanceTimersByTime(5000);
		});
		await flushAction();
		expect(onDeny).toHaveBeenCalledTimes(1);
		expect(screen.getByText('审批已超时，正在自动拒绝')).toBeTruthy();
	});

	it('关闭超时后不自动拒绝', () => {
		const onDeny = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					onAllow={() => undefined}
					onDeny={onDeny}
					idleTimeoutMs={0}
				/>
			</I18nProvider>,
		);
		expect(screen.queryByText(/自动拒绝/)).toBeNull();
		act(() => {
			jest.advanceTimersByTime(120_000);
		});
		expect(onDeny).not.toHaveBeenCalled();
	});

	it('高风险工具即使开启超时也保持阻塞', () => {
		const onDeny = jest.fn();
		render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval({ toolName: 'run_command', command: 'rm -rf build' })}
					onAllow={() => undefined}
					onDeny={onDeny}
					idleTimeoutMs={5000}
				/>
			</I18nProvider>,
		);
		expect(screen.queryByText(/自动拒绝/)).toBeNull();
		act(() => {
			jest.advanceTimersByTime(120_000);
		});
		expect(onDeny).not.toHaveBeenCalled();
	});
});

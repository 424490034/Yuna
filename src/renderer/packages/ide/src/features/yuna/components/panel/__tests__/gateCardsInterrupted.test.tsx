/**
 * 交互门卡片降级灰态组件测试（SP-1 T6）：
 * interruptedReason 存在时四类门卡片展示「已中断」提示并禁用操作按钮；
 * 无 interruptedReason 时按钮保持可用。
 */
import { act, fireEvent, render } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
jest.mock('../../../../../../../agent-chat/src/apis/voice', () => ({
	useSpeakVoice: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
	useStopVoice: () => [{}, jest.fn().mockResolvedValue({ data: { ok: true } })],
}));
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../../../../../agent-chat/src/components/panel/ToolApprovalCard';
import { AgentMistakeLimitDialog, type MistakeLimitPayload } from '../../../../../../../agent-chat/src/components/panel/AgentMistakeLimitDialog';
import { PlanQuestionDialog } from '../../../../../../../agent-chat/src/components/panel/PlanQuestionDialog';
import { AskFormDialog } from '../../../../../../../agent-chat/src/components/panel/AskFormDialog';
import { parseAskForm } from '../../../../../../../../../shared/ide/askForm/parse';
import type { PlanQuestion } from '../../../../../../../agent-chat/src/utils/planParser';
import type { AgentUserInputRequest } from '../../../../../../../agent-chat/src/types/agentSessionTypes';

// info jsdom 未实现 scrollIntoView，审批卡挂载 effect 需要 stub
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

/** 工具审批卡：降级时按钮禁用且展示原因 */
describe('ToolApprovalInlineCard interrupted', () => {
	const labels = {
		onAllow: () => undefined,
		onDeny: () => undefined,
		title: '允许执行此命令？',
		allowLabel: '允许',
		denyLabel: '拒绝',
	};

	it('interruptedReason 存在时禁用两个按钮并展示已中断原因', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval({ interruptedReason: '恢复失败：上下文缺失' })}
				/>
			</I18nProvider>,
		);
		const allow = container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow');
		const deny = container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--deny');
		expect(allow?.disabled).toBe(true);
		expect(deny?.disabled).toBe(true);
		const notice = container.querySelector('.ref-tool-approval-inline-notice');
		expect(notice?.textContent).toContain('已中断');
		expect(notice?.textContent).toContain('恢复失败：上下文缺失');
	});

	it('无 interruptedReason 时按钮可用且无提示条', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} payload={makeApproval()} />
			</I18nProvider>,
		);
		expect(container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow')?.disabled).toBe(false);
		expect(container.querySelector('.ref-tool-approval-inline-notice')).toBeNull();
	});

	it('提供 allowAlways 文案与回调时渲染「允许」+「始终」按钮并可点击', async () => {
		const onAllowAlways = jest.fn();
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval()}
					allowAlwaysLabel="允许"
					onAllowAlways={onAllowAlways}
				/>
			</I18nProvider>,
		);
		const btn = container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow-always');
		expect(btn).not.toBeNull();
		expect(btn?.textContent).toContain('允许');
		expect(btn?.textContent).toContain('始终');
		expect(btn?.disabled).toBe(false);
		// info 点击经异步回写门闩复位，需在 act 内等待微任务收敛
		await act(async () => {
			fireEvent.click(btn as HTMLButtonElement);
		});
		expect(onAllowAlways).toHaveBeenCalledTimes(1);
	});

	it('降级态下「允许」+「始终」按钮禁用', () => {
		const onAllowAlways = jest.fn();
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard
					{...labels}
					payload={makeApproval({ interruptedReason: '恢复失败：上下文缺失' })}
					allowAlwaysLabel="允许"
					onAllowAlways={onAllowAlways}
				/>
			</I18nProvider>,
		);
		const btn = container.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow-always');
		expect(btn?.disabled).toBe(true);
	});

	it('未提供 allowAlways 时不渲染「允许」+「始终」按钮', () => {
		const { container } = render(
			<I18nProvider>
				<ToolApprovalInlineCard {...labels} payload={makeApproval()} />
			</I18nProvider>,
		);
		expect(container.querySelector('.ref-tool-approval-btn--allow-always')).toBeNull();
	});
});

/** 错误上限门弹窗：降级时三个按钮禁用且展示原因 */
describe('AgentMistakeLimitDialog interrupted', () => {
	const payload: MistakeLimitPayload = {
		recoveryId: 'ml:t1:1:0',
		consecutiveFailures: 3,
		threshold: 3,
	};
	const handlers = {
		onContinue: () => undefined,
		onStop: () => undefined,
		onSendHint: () => undefined,
		title: '工具连续失败',
		body: '已连续 3 次失败',
		continueLabel: '继续尝试',
		stopLabel: '停止生成',
		hintFieldLabel: '补充说明',
		sendHintLabel: '发送说明并继续',
		hintPlaceholder: '例如：先只读文件',
	};

	it('interruptedReason 存在时禁用全部按钮并展示已中断原因', () => {
		render(
			<I18nProvider>
				<AgentMistakeLimitDialog
					open
					payload={{ ...payload, interruptedReason: '恢复失败：上下文缺失' }}
					{...handlers}
				/>
			</I18nProvider>,
		);
		// info 弹窗经 createPortal 挂载到 document.body，需从 body 查询
		for (const cls of ['ref-tool-approval-btn--allow', 'ref-tool-approval-btn--deny', 'ref-mistake-limit-btn-hint']) {
			expect(document.body.querySelector<HTMLButtonElement>(`.${cls}`)?.disabled).toBe(true);
		}
		expect(document.body.querySelector('.ref-mistake-limit-notice')?.textContent).toContain('恢复失败：上下文缺失');
	});

	it('无 interruptedReason 时按钮可用且无提示条', () => {
		render(
			<I18nProvider>
				<AgentMistakeLimitDialog open payload={payload} {...handlers} />
			</I18nProvider>,
		);
		expect(document.body.querySelector<HTMLButtonElement>('.ref-tool-approval-btn--allow')?.disabled).toBe(false);
		expect(document.body.querySelector('.ref-mistake-limit-notice')).toBeNull();
	});
});

/** 计划提问卡：降级时跳过/继续禁用且展示原因 */
describe('PlanQuestionDialog interrupted', () => {
	const question: PlanQuestion = {
		text: '选择实现方案',
		options: [
			{ id: '1', label: '方案A' },
			{ id: '2', label: '方案B' },
		],
	};

	it('interruptedReason 存在时禁用两个按钮并展示已中断原因', () => {
		const { container } = render(
			<I18nProvider>
				<PlanQuestionDialog
					question={{ ...question, interruptedReason: '恢复失败：上下文缺失' }}
					onSubmit={() => undefined}
					onSkip={() => undefined}
				/>
			</I18nProvider>,
		);
		expect(container.querySelector<HTMLButtonElement>('.ref-plan-q-btn--primary')?.disabled).toBe(true);
		expect(container.querySelector<HTMLButtonElement>('.ref-plan-q-btn--ghost')?.disabled).toBe(true);
		expect(container.querySelector('.ref-plan-q-notice')?.textContent).toContain('恢复失败：上下文缺失');
	});

	it('无 interruptedReason 时按钮不因降级禁用', () => {
		const { container } = render(
			<I18nProvider>
				<PlanQuestionDialog question={question} onSubmit={() => undefined} onSkip={() => undefined} />
			</I18nProvider>,
		);
		expect(container.querySelector('.ref-plan-q-notice')).toBeNull();
		// info 未选择时继续按钮本就禁用（既有逻辑），跳过按钮不受降级影响保持可用
		expect(container.querySelector<HTMLButtonElement>('.ref-plan-q-btn--ghost')?.disabled).toBe(false);
	});
});

/** ask 表单卡：降级时提交禁用且展示原因 */
describe('AskFormDialog interrupted', () => {
	const html =
		'<form><p>是否继续？</p><label><input type="radio" name="go" value="yes"> 继续</label><label><input type="radio" name="go" value="no"> 停止</label></form>';
	const request: AgentUserInputRequest = {
		requestId: 'ui:t1:1:0',
		agentId: 'agent-x',
		agentTitle: '子任务',
		html,
		form: parseAskForm(html),
		createdAt: 100,
	};

	it('interruptedReason 存在时提交禁用并展示已中断原因', () => {
		const { container } = render(
			<I18nProvider>
				<AskFormDialog
					request={{ ...request, interruptedReason: '恢复失败：上下文缺失' }}
					onSubmit={() => Promise.resolve()}
				/>
			</I18nProvider>,
		);
		expect(container.querySelector<HTMLButtonElement>('.ref-plan-q-btn--primary')?.disabled).toBe(true);
		expect(container.querySelector('.ref-plan-q-notice')?.textContent).toContain('恢复失败：上下文缺失');
	});

	it('无 interruptedReason 时不展示提示条', () => {
		const { container } = render(
			<I18nProvider>
				<AskFormDialog request={request} onSubmit={() => Promise.resolve()} />
			</I18nProvider>,
		);
		expect(container.querySelector('.ref-plan-q-notice')).toBeNull();
	});
});

/**
 * Harness 挂起交互门卡：复用 IDE 现成审批卡 / ask 表单 / 计划提问 / 错误上限 / 首包预警组件
 * 提交走既有 chatRpc 通道（agent:toolApprovalRespond 等），门解决后快照自然消失
 */
import { useCallback } from 'react';
import { useI18n } from '../../../yuna/i18n';
import { ToolApprovalInlineCard, type ToolApprovalPayload } from '../../../yuna/components/panel/ToolApprovalCard';
import { AskFormDialog } from '../../../yuna/components/panel/AskFormDialog';
import { PlanQuestionDialog } from '../../../yuna/components/panel/PlanQuestionDialog';
import { AgentMistakeLimitDialog } from '../../../yuna/components/panel/AgentMistakeLimitDialog';
import { AgentFirstChunkGateDialog } from '../../../yuna/components/panel/AgentFirstChunkGateDialog';
import type { AgentUserInputSubmission } from '../../../yuna/types/agentSessionTypes';
import type { HarnessGateSnapshot } from '../../hooks/useHarnessGates';

/** 门卡区块属性 */
export interface HarnessGateCardsProps {
	/** 挂起门条目 */
	gates: HarnessGateSnapshot[];
	/** 门来源标签（threadId → 显示名） */
	threadLabelOf: (threadId: string) => string;
	/** 提交后立即刷新快照（由 useHarnessGates 提供） */
	onRefresh: () => void;
}

/** Harness 挂起交互门卡区块 */
export function HarnessGateCards({ gates, threadLabelOf, onRefresh }: HarnessGateCardsProps) {
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;

	/** 审批响应（同意/拒绝；scope 存在时主进程记录会话内同类操作免审批） */
	const respondToolApproval = useCallback(
		async (approvalId: string, approved: boolean, scope?: 'session') => {
			if (!shell) {
				return;
			}
			await shell
				.invoke('agent:toolApprovalRespond', {
					approvalId,
					approved,
					...(scope ? { scope } : {}),
				})
				.catch(() => undefined);
			onRefresh();
		},
		[shell, onRefresh],
	);

	/** ask 表单提交（数据回灌 waiter，worker 本轮继续） */
	const respondUserInput = useCallback(
		async (requestId: string, submission: AgentUserInputSubmission) => {
			if (!shell) {
				return;
			}
			await shell
				.invoke('agent:userInputRespond', {
					requestId,
					data: submission.data,
					...(submission.optionNotes?.length ? { optionNotes: submission.optionNotes } : {}),
					...(submission.aborted ? { aborted: true } : {}),
				})
				.catch(() => undefined);
			onRefresh();
		},
		[shell, onRefresh],
	);

	/** 计划提问提交/跳过（plan_question 通道） */
	const respondPlanQuestion = useCallback(
		async (requestId: string, answerText: string, skipped: boolean) => {
			if (!shell) {
				return;
			}
			await shell
				.invoke('plan:toolQuestionRespond', {
					requestId,
					answerText,
					skipped,
				})
				.catch(() => undefined);
			onRefresh();
		},
		[shell, onRefresh],
	);

	// info 无挂起门时不渲染区块
	if (gates.length === 0) {
		return null;
	}
	return (
		<>
			{gates.map((gate) => (
				<GateCard
					key={gate.id}
					gate={gate}
					sourceLabel={threadLabelOf(gate.threadId)}
					onAllow={(approvalId, scope) => void respondToolApproval(approvalId, true, scope)}
					onDeny={(approvalId) => void respondToolApproval(approvalId, false)}
					onAskSubmit={(requestId, submission) => void respondUserInput(requestId, submission)}
					onPlanAnswer={(requestId, answer) => void respondPlanQuestion(requestId, answer, false)}
					onPlanSkip={(requestId) => void respondPlanQuestion(requestId, '', true)}
					onMistakeRespond={(recoveryId, action, hint) =>
						void respondMistakeLimit(recoveryId, action, hint, onRefresh)
					}
					onFirstChunkRespond={(gateId, action) =>
						void respondFirstChunkGate(gateId, action, onRefresh)
					}
				/>
			))}
		</>
	);
}

/** 单张门卡属性 */
interface GateCardProps {
	/** 门条目 */
	gate: HarnessGateSnapshot;
	/** 来源线程显示名 */
	sourceLabel: string;
	/** 允许审批 */
	onAllow: (approvalId: string, scope?: 'session') => void;
	/** 拒绝审批 */
	onDeny: (approvalId: string) => void;
	/** ask 表单提交 */
	onAskSubmit: (requestId: string, submission: AgentUserInputSubmission) => void;
	/** 计划提问回答 */
	onPlanAnswer: (requestId: string, answer: string) => void;
	/** 计划提问跳过 */
	onPlanSkip: (requestId: string) => void;
	/** 错误上限响应 */
	onMistakeRespond: (recoveryId: string, action: 'continue' | 'stop' | 'hint', hint?: string) => void;
	/** 首包预警响应 */
	onFirstChunkRespond: (gateId: string, action: 'continue' | 'stop') => void;
}

/** 单张门卡（按 kind 分发到 IDE 组件原样渲染） */
function GateCard({
	gate,
	sourceLabel,
	onAllow,
	onDeny,
	onAskSubmit,
	onPlanAnswer,
	onPlanSkip,
	onMistakeRespond,
	onFirstChunkRespond,
}: GateCardProps) {
	const { t } = useI18n();
	/** 来源标注行（哪个线程/工单在等确认） */
	const source = <span className="harness-gate-source">{sourceLabel}</span>;
	if (gate.kind === 'tool_approval') {
		/** 审批载荷（agentId 标注子任务来源） */
		const payload: ToolApprovalPayload = {
			approvalId: gate.request.approvalId,
			toolName: gate.request.toolName,
			...(gate.request.command ? { command: gate.request.command } : {}),
			...(gate.request.path ? { path: gate.request.path } : {}),
			...(gate.agentId ? { agentId: gate.agentId } : {}),
			...(gate.interrupted ? { interrupted: true } : {}),
			...(gate.interruptedReason ? { interruptedReason: gate.interruptedReason } : {}),
		};
		/** 标题映射（与 AgentChatPanel 同款：shell/调试/MCP/写入） */
		const title = ['Bash', 'run_command', 'terminal'].includes(gate.request.toolName)
			? t('agent.toolApproval.titleShell')
			: gate.request.toolName === 'debug'
				? t('agent.toolApproval.titleDebug')
				: gate.request.toolName.startsWith('mcp__')
					? t('agent.toolApproval.titleMcp')
					: t('agent.toolApproval.titleWrite');
		return (
			<div className="harness-conv-row is-gate">
				{source}
				<ToolApprovalInlineCard
					payload={payload}
					onAllow={(scope) => onAllow(gate.request.approvalId, scope)}
					onDeny={() => onDeny(gate.request.approvalId)}
					title={title}
					allowLabel={t('agent.toolApproval.allow')}
					denyLabel={t('agent.toolApproval.deny')}
					allowAlwaysLabel={t('agent.toolApproval.allowAlways')}
				/>
			</div>
		);
	}
	if (gate.kind === 'user_input') {
		return (
			<div className="harness-conv-row is-gate">
				{source}
				<AskFormDialog
					request={gate.request}
					onSubmit={async (submission) => onAskSubmit(gate.request.requestId, submission)}
				/>
			</div>
		);
	}
	if (gate.kind === 'plan_question') {
		return (
			<div className="harness-conv-row is-gate">
				{source}
				<PlanQuestionDialog
					question={gate.request.question}
					onSubmit={(answer) => onPlanAnswer(gate.request.requestId, answer)}
					onSkip={() => onPlanSkip(gate.request.requestId)}
				/>
			</div>
		);
	}
	if (gate.kind === 'mistake_limit') {
		return (
			<AgentMistakeLimitDialog
				open
				payload={{
					recoveryId: gate.request.recoveryId,
					consecutiveFailures: gate.request.consecutiveFailures,
					threshold: gate.request.threshold,
					...(gate.interrupted ? { interrupted: true } : {}),
					...(gate.interruptedReason ? { interruptedReason: gate.interruptedReason } : {}),
				}}
				onContinue={() => onMistakeRespond(gate.request.recoveryId, 'continue')}
				onStop={() => onMistakeRespond(gate.request.recoveryId, 'stop')}
				onSendHint={(hint) => onMistakeRespond(gate.request.recoveryId, 'hint', hint)}
				title={t('agent.mistakeLimit.title')}
				body={t('agent.mistakeLimit.body', {
					count: String(gate.request.consecutiveFailures),
					threshold: String(gate.request.threshold),
				})}
				continueLabel={t('agent.mistakeLimit.continue')}
				stopLabel={t('agent.mistakeLimit.stop')}
				hintFieldLabel={t('agent.mistakeLimit.hintField')}
				sendHintLabel={t('agent.mistakeLimit.sendHint')}
				hintPlaceholder={t('agent.mistakeLimit.hintPlaceholder')}
			/>
		);
	}
	return (
		<AgentFirstChunkGateDialog
			open
			payload={{
				gateId: gate.request.gateId,
				warnMs: gate.request.warnMs,
				terminateMs: gate.request.terminateMs,
				...(gate.interrupted ? { interrupted: true } : {}),
				...(gate.interruptedReason ? { interruptedReason: gate.interruptedReason } : {}),
			}}
			onContinue={() => onFirstChunkRespond(gate.request.gateId, 'continue')}
			onStop={() => onFirstChunkRespond(gate.request.gateId, 'stop')}
			title={t('agent.firstChunkGate.title')}
			body={t('agent.firstChunkGate.body', {
				warnSeconds: String(Math.round(gate.request.warnMs / 1000)),
				terminateMinutes: String(Math.max(1, Math.round(gate.request.terminateMs / 60000))),
			})}
			continueLabel={t('agent.firstChunkGate.continue')}
			stopLabel={t('agent.firstChunkGate.stop')}
		/>
	);
}

/** 错误上限响应（继续/停止/提示） */
async function respondMistakeLimit(
	recoveryId: string,
	action: 'continue' | 'stop' | 'hint',
	hint: string | undefined,
	onRefresh: () => void,
): Promise<void> {
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
	if (!shell) {
		return;
	}
	await shell
		.invoke('agent:mistakeLimitRespond', {
			recoveryId,
			action,
			hint: hint ?? '',
		})
		.catch(() => undefined);
	onRefresh();
}

/** 首包预警响应（继续等待/立即终止） */
async function respondFirstChunkGate(
	gateId: string,
	action: 'continue' | 'stop',
	onRefresh: () => void,
): Promise<void> {
	const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
	if (!shell) {
		return;
	}
	await shell
		.invoke('agent:firstChunkGateRespond', {
			gateId,
			action,
		})
		.catch(() => undefined);
	onRefresh();
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/I18nContext';
import { useToolApprovalIdleTimeout } from '../../hooks/useToolApprovalIdleTimeout';
import { useToolApprovalKeyboard } from '../../hooks/useToolApprovalKeyboard';
import {
	APPROVAL_SHORTCUT_ARM_MS,
	isApprovalIdleTimeoutEligible,
} from '../../utils/toolApprovalInteraction';
import {
	ToolApprovalActions,
	ToolApprovalDraftField,
	ToolApprovalScopeRow,
	ToolApprovalTimeoutNotice,
} from './ToolApprovalDraft';

export type ToolApprovalPayload = {
	approvalId: string;
	toolName: string;
	command?: string;
	path?: string;
	/** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
	detail?: string;
	/** 子任务审批标识（存在时标题下方展示「来自子任务」副标题） */
	agentId?: string;
	/** true=恢复态门（重启后无活 waiter，可两段式续跑） */
	interrupted?: boolean;
	/** 存在=降级灰态（快照损坏/上下文缺失，禁用操作按钮并提示原因） */
	interruptedReason?: string;
	/** 审批回写失败提示（保留卡片，用户可直接重试） */
	submitError?: string;
};

type Props = {
	payload: ToolApprovalPayload | null;
	/** 允许回调（勾选会话范围时携带 scope='session'，主进程记忆后同会话同类操作免审批） */
	onAllow: (scope?: 'session') => void;
	onDeny: () => void;
	/** 拒绝并回传说明：经既有用户消息通道发送给模型（未提供时不展示说明输入） */
	onDenyWithMessage?: (message: string) => void | Promise<void>;
	/** 空闲自动拒绝时长（毫秒，0=关闭；默认关闭，不改变既有阻塞语义） */
	idleTimeoutMs?: number;
	title: string;
	/** 子任务来源副标题（payload.agentId 存在时传入） */
	subtitle?: string;
	allowLabel: string;
	denyLabel: string;
	/** 「始终允许」按钮文案；为空时不渲染该按钮 */
	allowAlwaysLabel?: string;
	/** 审批卡「始终允许」点击回调（由父级写入工具权限规则后触发 onAllow） */
	onAllowAlways?: () => void | Promise<void>;
};

export function ToolApprovalInlineCard({
	payload,
	onAllow,
	onDeny,
	onDenyWithMessage,
	idleTimeoutMs = 0,
	title,
	subtitle,
	allowLabel,
	denyLabel,
	allowAlwaysLabel,
	onAllowAlways,
}: Props) {
	const rootRef = useRef<HTMLDivElement>(null);
	const denyBtnRef = useRef<HTMLButtonElement>(null);
	const { t } = useI18n();
	// info 会话范围勾选态（勾选后点「允许」携带 scope=session）
	const [sessionScope, setSessionScope] = useState(false);
	// info 拒绝说明草稿（非空时主操作变为「拒绝并发送」）
	const [draft, setDraft] = useState('');
	// info 降级灰态（快照损坏/上下文缺失）：禁用操作按钮并展示原因提示
	const degraded = !!payload?.interruptedReason;
	// info 审批回写进行中：禁用全部按钮并阻止重复提交
	const [submitting, setSubmitting] = useState(false);
	// info 同步门闩：覆盖同一事件循环内的连续点击
	const submittingRef = useRef(false);
	// info 键位保护窗口截止时间（挂载后 APPROVAL_SHORTCUT_ARM_MS 内忽略 Enter 与允许快捷键）
	const armedAtRef = useRef(0);

	// info 审批回写：异步期间保持禁用，完成后恢复（成功时卡片会随载荷清空卸载）
	const runAction = useCallback((action: () => void | Promise<void>) => {
		if (submittingRef.current) {
			return;
		}
		submittingRef.current = true;
		setSubmitting(true);
		const reset = (): void => {
			submittingRef.current = false;
			setSubmitting(false);
		};
		try {
			Promise.resolve(action()).catch(() => undefined).finally(reset);
		} catch {
			reset();
		}
	}, []);

	// info 操作按钮统一禁用条件
	const actionsDisabled = degraded || submitting;
	// info 空闲超时资格：关闭/高风险/恢复态/回写失败一律不自动拒绝
	const timeoutEligible =
		!!payload &&
		isApprovalIdleTimeoutEligible({
			toolName: payload.toolName,
			interrupted: payload.interrupted,
			interruptedReason: payload.interruptedReason,
			submitError: payload.submitError,
			timeoutMs: idleTimeoutMs,
		});
	// info 超时回落拒绝（复用回写门闩，避免与点击并发重复提交）
	const handleIdleTimeout = useCallback(() => {
		runAction(onDeny);
	}, [runAction, onDeny]);
	const { remainingSeconds, expired, reset: resetIdleTimeout } = useToolApprovalIdleTimeout({
		approvalId: payload?.approvalId ?? '',
		timeoutMs: idleTimeoutMs,
		eligible: timeoutEligible,
		onTimeout: handleIdleTimeout,
	});

	// info 审批载荷切换时重置进行中状态与草稿，避免下一张卡被旧状态锁死
	useEffect(() => {
		submittingRef.current = false;
		setSubmitting(false);
		setDraft('');
		armedAtRef.current = Date.now() + APPROVAL_SHORTCUT_ARM_MS;
	}, [payload?.approvalId]);

	// info 每张新审批卡重置会话范围勾选（逐卡独立决策，不跨卡继承）
	useEffect(() => {
		setSessionScope(false);
	}, [payload]);

	useEffect(() => {
		if (!payload) {
			return;
		}
		rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		queueMicrotask(() => denyBtnRef.current?.focus());
	}, [payload]);

	// info 审批卡键盘：Ctrl/Cmd+Enter 允许；说明草稿内 Enter 拒绝并发送；Esc 拒绝
	useToolApprovalKeyboard({
		active: !!payload && !degraded,
		armedAtRef,
		actionsDisabled,
		draft,
		sessionScope,
		onAllow,
		onDeny,
		onDenyWithMessage,
		runAction,
		resetIdleTimeout,
	});

	// info 草稿变更：同步状态并重置空闲倒计时（持续输入不算空闲）
	const handleDraftChange = useCallback(
		(value: string) => {
			setDraft(value);
			resetIdleTimeout();
		},
		[resetIdleTimeout],
	);

	if (!payload) {
		return null;
	}

	// info shell 类工具（run_command/terminal/旧 Bash）展示命令正文；debug 展示调试摘要（action+program 等）；其余展示路径或工具名
	const isShellTool =
		payload.toolName === 'Bash' ||
		payload.toolName === 'run_command' ||
		payload.toolName === 'terminal' ||
		payload.toolName === 'debug';
	const body = payload.detail
		? payload.detail
		: isShellTool
			? (payload.command ?? payload.toolName)
			: payload.path
				? `${payload.toolName}: ${payload.path}`
				: payload.toolName;
	// info 说明草稿非空且具备回传通道时，拒绝主操作变为「拒绝并发送」
	const hasDraftMessage = draft.trim().length > 0;
	const denyAndSend = hasDraftMessage && !!onDenyWithMessage;

	return (
		<div
			ref={rootRef}
			className={`ref-tool-approval-inline ${degraded ? 'is-interrupted' : ''}`}
			role="region"
			aria-labelledby="ref-tool-approval-inline-title"
		>
			<div className="ref-tool-approval-inline-inner">
				<h2 id="ref-tool-approval-inline-title" className="ref-tool-approval-inline-title">
					{title}
				</h2>
				{subtitle ? (
					<p className="ref-tool-approval-inline-subtitle">{subtitle}</p>
				) : null}
				{degraded ? (
					<p className="ref-tool-approval-inline-notice">
						{t('agent.gateInterrupted', { reason: payload.interruptedReason ?? '' })}
					</p>
				) : payload.interrupted ? (
					// info 恢复态来源标注（审查修复 R2）：重启前挂起的门可续跑，标注来源防误认为新门
					<p className="ref-tool-approval-inline-notice">{t('agent.gateRestored')}</p>
				) : null}
				{!degraded && payload.submitError ? (
					<p className="ref-tool-approval-inline-error" role="alert">
						{payload.submitError}
					</p>
				) : null}
				<pre className="ref-tool-approval-inline-body">{body}</pre>
				{onDenyWithMessage ? (
					<ToolApprovalDraftField
						value={draft}
						placeholder={t('agent.toolApproval.denyMessagePlaceholder')}
						disabled={actionsDisabled}
						onChange={handleDraftChange}
					/>
				) : null}
				{remainingSeconds !== null || expired ? (
					<ToolApprovalTimeoutNotice
						expired={expired}
						text={
							expired
								? t('agent.toolApproval.idleTimeoutExpired')
								: t('agent.toolApproval.idleTimeoutCountdown', {
										seconds: String(remainingSeconds ?? 0),
									})
						}
					/>
				) : null}
				<ToolApprovalScopeRow degraded={degraded}>
					<input
						type="checkbox"
						checked={sessionScope}
						disabled={degraded}
						onChange={(e) => setSessionScope(e.target.checked)}
					/>
					<span>{t('agent.toolApproval.allowSessionScope')}</span>
				</ToolApprovalScopeRow>
				<ToolApprovalActions
					actionsDisabled={actionsDisabled}
					submitting={submitting}
					denyButtonRef={denyBtnRef}
					allowAlwaysLabel={allowAlwaysLabel}
					onAllowAlways={onAllowAlways}
					denyLabel={denyLabel}
					onDeny={onDeny}
					denyAndSendLabel={t('agent.toolApproval.denyAndSend')}
					onDenyWithMessage={onDenyWithMessage}
					draft={draft}
					denyAndSend={denyAndSend}
					allowLabel={allowLabel}
					onAllow={onAllow}
					sessionScope={sessionScope}
					runAction={runAction}
				/>
			</div>
		</div>
	);
}

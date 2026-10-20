import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/I18nContext';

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
};

type Props = {
	payload: ToolApprovalPayload | null;
	onAllow: () => void;
	onDeny: () => void;
	title: string;
	/** 子任务来源副标题（payload.agentId 存在时传入） */
	subtitle?: string;
	allowLabel: string;
	denyLabel: string;
	/** 「始终允许」按钮文案；为空时不渲染该按钮 */
	allowAlwaysLabel?: string;
	/** 审批卡「始终允许」点击回调（由父级写入工具权限规则后触发 onAllow） */
	onAllowAlways?: () => void;
};

export function ToolApprovalInlineCard({
	payload,
	onAllow,
	onDeny,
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
	// info 降级灰态（快照损坏/上下文缺失）：禁用操作按钮并展示原因提示
	const degraded = !!payload?.interruptedReason;

	useEffect(() => {
		if (!payload) {
			return;
		}
		rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		queueMicrotask(() => denyBtnRef.current?.focus());
	}, [payload]);

	useEffect(() => {
		if (!payload || degraded) {
			return;
		}
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				onDeny();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [payload, degraded, onDeny]);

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
				<pre className="ref-tool-approval-inline-body">{body}</pre>
				<div className="ref-tool-approval-inline-actions">
					{allowAlwaysLabel && onAllowAlways ? (
						<button
							type="button"
							className="ref-tool-approval-btn ref-tool-approval-btn--allow-always"
							disabled={degraded}
							onClick={onAllowAlways}
						>
							{allowAlwaysLabel}
						</button>
					) : null}
					<button
						ref={denyBtnRef}
						type="button"
						className="ref-tool-approval-btn ref-tool-approval-btn--deny"
						disabled={degraded}
						onClick={onDeny}
					>
						{denyLabel}
					</button>
					<button
						type="button"
						className="ref-tool-approval-btn ref-tool-approval-btn--allow"
						disabled={degraded}
						onClick={onAllow}
					>
						{allowLabel}
					</button>
				</div>
			</div>
		</div>
	);
}

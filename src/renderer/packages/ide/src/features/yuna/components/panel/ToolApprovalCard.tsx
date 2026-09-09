import { useEffect, useRef } from 'react';

export type ToolApprovalPayload = {
	approvalId: string;
	toolName: string;
	command?: string;
	path?: string;
	/** 子任务审批标识（存在时标题下方展示「来自子任务」副标题） */
	agentId?: string;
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
};

export function ToolApprovalInlineCard({ payload, onAllow, onDeny, title, subtitle, allowLabel, denyLabel }: Props) {
	const rootRef = useRef<HTMLDivElement>(null);
	const denyBtnRef = useRef<HTMLButtonElement>(null);

	useEffect(() => {
		if (!payload) {
			return;
		}
		rootRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
		queueMicrotask(() => denyBtnRef.current?.focus());
	}, [payload]);

	useEffect(() => {
		if (!payload) {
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
	}, [payload, onDeny]);

	if (!payload) {
		return null;
	}

	// info shell 类工具（run_command/terminal/旧 Bash）展示命令正文；其余展示路径或工具名
	const isShellTool =
		payload.toolName === 'Bash' ||
		payload.toolName === 'run_command' ||
		payload.toolName === 'terminal';
	const body = isShellTool
		? (payload.command ?? payload.toolName)
		: payload.path
			? `${payload.toolName}: ${payload.path}`
			: payload.toolName;

	return (
		<div
			ref={rootRef}
			className="ref-tool-approval-inline"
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
				<pre className="ref-tool-approval-inline-body">{body}</pre>
				<div className="ref-tool-approval-inline-actions">
					<button ref={denyBtnRef} type="button" className="ref-tool-approval-btn ref-tool-approval-btn--deny" onClick={onDeny}>
						{denyLabel}
					</button>
					<button type="button" className="ref-tool-approval-btn ref-tool-approval-btn--allow" onClick={onAllow}>
						{allowLabel}
					</button>
				</div>
			</div>
		</div>
	);
}

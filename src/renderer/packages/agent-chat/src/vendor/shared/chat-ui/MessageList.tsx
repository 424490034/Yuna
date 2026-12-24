// 消息列表：按注入模型渲染用户气泡、助手正文、思考块、工具分组、中止标记与分隔行
import { useState, type ReactNode } from 'react';
import { Markdown } from './Markdown';
import { TurnActions } from './TurnActions';
import type {
	ChatTurnAction,
	ChatTurnActionId,
	ChatUiAssistantMessage,
	ChatUiAttachment,
	ChatUiMarkdownRenderers,
	ChatUiMessage,
	ChatUiMessageRef,
	ChatUiT,
	ChatUiThinkingPart,
	ChatUiToolChange,
	ChatUiToolGroupPart,
	ChatUiToolStatus,
	ChatUiToolStep,
	ChatUiUserMessage,
	ChatUiXdevDispatch,
} from './types';

/** 消息列表属性 */
export interface MessageListProps {
	/** 文案注入 */
	t: ChatUiT;
	/** 消息列表 */
	messages: ChatUiMessage[];
	/** 按消息计算可用动作 */
	actionsFor?: (message: ChatUiMessage, index: number) => ChatTurnAction[];
	/** 执行轮次动作 */
	onTurnAction?: (action: ChatTurnActionId, ref: ChatUiMessageRef) => void;
	/** 打开图片（点击用户附件） */
	onOpenImage?: (attachment: ChatUiAttachment) => void;
	/** 思考块自定义渲染器 */
	renderThinking?: (part: ChatUiThinkingPart) => ReactNode;
	/** 工具分组自定义渲染器 */
	renderToolCard?: (group: ChatUiToolGroupPart) => ReactNode;
	/** Markdown 渲染注册表（如代码高亮围栏） */
	markdownRenderers?: ChatUiMarkdownRenderers;
	/** 空态标题 */
	emptyTitle?: string;
	/** 空态提示 */
	emptyHint?: string;
	/** 是否正在流式输出（展示等待点） */
	streaming?: boolean;
	/** 追加类名 */
	className?: string;
}

/** 折叠箭头 */
function Chevron({ open }: { open: boolean }): ReactNode {
	return (
		<svg
			viewBox="0 0 16 16"
			width="12"
			height="12"
			fill="none"
			aria-hidden
			className={`yuna-chat-chevron${open ? ' is-open' : ''}`}
		>
			<path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
}

/** 工具步骤状态文案 */
function stepStatusLabel(t: ChatUiT, step: ChatUiToolStep): string {
	if (step.statusLabel) {
		return step.statusLabel;
	}
	if (step.status === 'running') {
		return t('chatUi.tool.running', '执行中');
	}
	if (step.status === 'done') {
		return t('chatUi.tool.done', '完成');
	}
	if (step.status === 'error') {
		return t('chatUi.tool.error', '失败');
	}
	return t('chatUi.tool.pending', '等待中');
}

/** 格式化工具入参为可读文本 */
function formatToolArgs(args: unknown): string {
	if (typeof args === 'string') {
		return args.slice(0, 4000);
	}
	try {
		return JSON.stringify(args, null, 2).slice(0, 4000);
	} catch {
		return String(args);
	}
}

/** 拆分统一 diff 为行（限制条数，避免超长） */
function splitDiffLines(diff: string): string[] {
	return diff.split('\n').slice(0, 200);
}

/** 结果是否包含图片/媒体标记（决定用 Markdown 渲染） */
function looksLikeRichResult(result: string): boolean {
	return /!\[[^\]]*\]\(|<img\b|data:image\/|https?:\/\/[^\s)]+\.(png|jpe?g|gif|webp)(\?|\)|\s|$)/i.test(result);
}

/** 判定单行 diff 的类型修饰符 */
function diffLineClass(line: string): string {
	if (line.startsWith('@@')) {
		return 'is-meta';
	}
	if (line.startsWith('+++') || line.startsWith('---')) {
		return 'is-meta';
	}
	if (line.startsWith('+')) {
		return 'is-add';
	}
	if (line.startsWith('-')) {
		return 'is-del';
	}
	return '';
}

/** 差异卡折叠阈值（行） */
const DIFF_PREVIEW_LINES = 12;

/** 文件差异卡：文件名 + 增删统计 + 统一 diff 行（超长折叠） */
function DiffCard({ change }: { change: ChatUiToolChange }): ReactNode {
	const [expanded, setExpanded] = useState(false);
	const lines = change.diff ? splitDiffLines(change.diff) : change.newStr ? splitDiffLines(change.newStr) : [];
	const collapsible = lines.length > DIFF_PREVIEW_LINES;
	const shown = collapsible && !expanded ? lines.slice(0, DIFF_PREVIEW_LINES) : lines;
	return (
		<div className="ref-agent-diff-card" role="article">
			<div className="ref-agent-diff-card-head">
				<span className="ref-agent-diff-card-name" title={change.path}>
					{change.path}
				</span>
				<span className="ref-agent-diff-card-stats">
					{change.additions > 0 ? <span className="ref-agent-diff-stat-add">+{change.additions}</span> : null}
					{change.deletions > 0 ? <span className="ref-agent-diff-stat-del">-{change.deletions}</span> : null}
				</span>
			</div>
			{lines.length > 0 ? (
				<div className="ref-agent-diff-lines-wrap">
					<div className="ref-agent-diff-lines" role="region">
						{shown.map((line, index) => (
							<div key={`${index}-${line.length}`} className={`ref-agent-diff-line ${diffLineClass(line)}`}>
								{line || ' '}
							</div>
						))}
					</div>
					{collapsible && !expanded ? <div className="ref-agent-diff-preview-fade" aria-hidden /> : null}
				</div>
			) : null}
			{collapsible ? (
				<button type="button" className="ref-agent-diff-toggle" onClick={() => setExpanded((value) => !value)}>
					{expanded ? '收起差异' : `展开全部（${lines.length} 行）`}
				</button>
			) : null}
		</div>
	);
}

/** 设备调用卡：xd:// 名称 + 权限层 + 模式 + 状态 + 可展开入参 */
function XdevCard({ xdev, status }: { xdev: ChatUiXdevDispatch; status: ChatUiToolStatus }): ReactNode {
	const [expanded, setExpanded] = useState(false);
	const isHelp = xdev.mode === 'help';
	const argKeys = xdev.args ? Object.keys(xdev.args) : [];
	const argsPreview = JSON.stringify(xdev.args ?? {}, null, 2);
	const truncated =
		!expanded && !isHelp && argsPreview.length > 300 ? `${argsPreview.slice(0, 300)}\n...` : argsPreview;
	const statusModifier = status === 'error' ? 'err' : status === 'done' ? 'ok' : 'pending';
	const glyph = statusModifier === 'ok' ? '✓' : statusModifier === 'err' ? '✕' : '…';
	return (
		<div className="ref-xdev-card">
			<button
				type="button"
				className="ref-xdev-card-header"
				aria-expanded={expanded}
				onClick={() => setExpanded((value) => !value)}
			>
				<span className="ref-xdev-card-name">{`xd://${xdev.tool}`}</span>
				{xdev.tier ? <span className={`ref-xdev-card-tier ref-xdev-card-tier--${xdev.tier}`}>{xdev.tier}</span> : null}
				<span className="ref-xdev-card-meta">{isHelp ? 'docs' : 'execute'}</span>
				{!isHelp && argKeys.length > 0 ? (
					<span className="ref-xdev-card-meta" title={argKeys.join(', ')}>
						{argKeys.length} args
					</span>
				) : null}
				<span className={`ref-xdev-card-status ref-xdev-card-status--${statusModifier}`}>{glyph}</span>
			</button>
			{expanded ? <pre className="ref-xdev-card-body">{isHelp ? '(见结果文本)' : truncated}</pre> : null}
		</div>
	);
}

/** 单个工具步骤卡：标题 + 状态 + 可展开参数/结果/文件差异 */
function ToolStepCard({ t, step }: { t: ChatUiT; step: ChatUiToolStep }): ReactNode {
	const [open, setOpen] = useState(false);
	if (step.xdev) {
		return <XdevCard xdev={step.xdev} status={step.status} />;
	}
	const hasChanges = (step.changes?.length ?? 0) > 0;
	const hasBody =
		step.args !== undefined ||
		step.result !== undefined ||
		Boolean(step.error) ||
		hasChanges ||
		Boolean(step.inputStream);
	const modifier = step.status === 'error' ? 'err' : step.status === 'done' ? 'ok' : 'pending';
	const dotModifier = step.status === 'error' ? 'err' : 'ok';
	return (
		<div className={`ref-tool-card ref-tool-card--${modifier}`}>
			<button
				type="button"
				className="ref-tool-card-header"
				aria-expanded={open}
				disabled={!hasBody}
				onClick={() => setOpen((value) => !value)}
			>
				{step.status === 'running' ? (
					<span className="ref-tool-card-spinner" aria-hidden />
				) : (
					<span className={`ref-tool-card-status-dot ref-tool-card-status-dot--${dotModifier}`} aria-hidden />
				)}
				<span className="ref-tool-card-label">{step.name || step.title}</span>
				{step.name && step.title ? (
					<span className="ref-tool-card-summary" title={step.title}>
						{step.title}
					</span>
				) : null}
				<span className="ref-tool-card-summary">{stepStatusLabel(t, step)}</span>
				{hasBody ? <Chevron open={open} /> : null}
			</button>
			{step.error ? <div className="ref-tool-card-error-preview">{step.error}</div> : null}
			{open && hasBody ? (
				<div className="ref-tool-card-body">
					{step.args !== undefined ? (
						<div className="ref-tool-card-section">
							<div className="ref-tool-card-section-title">{t('chatUi.tool.args', '参数')}</div>
							<pre className="ref-tool-card-pre">{formatToolArgs(step.args)}</pre>
						</div>
					) : null}
					{step.args === undefined && step.inputStream ? (
						<div className="ref-tool-card-section">
							<div className="ref-tool-card-section-title">{t('chatUi.tool.inputStream', '参数（生成中）')}</div>
							<pre className="ref-tool-card-pre">{step.inputStream}</pre>
						</div>
					) : null}
					{step.result ? (
						<div className="ref-tool-card-section">
							<div className="ref-tool-card-section-title">{t('chatUi.tool.result', '结果')}</div>
							{looksLikeRichResult(step.result) ? (
								<Markdown content={step.result} className="ref-tool-result-md" />
							) : (
								<pre className="ref-tool-card-pre">{step.result}</pre>
							)}
						</div>
					) : null}
					{hasChanges ? (
						<div className="ref-tool-card-section">
							<div className="ref-tool-card-section-title">{t('chatUi.tool.changes', '文件变更')}</div>
							{(step.changes ?? []).map((change) => (
								<DiffCard key={change.path} change={change} />
							))}
						</div>
					) : null}
				</div>
			) : null}
			{step.exitCode !== undefined || step.durationMs !== undefined || step.timedOut ? (
				<div className={`ref-tool-card-footer ${step.status === 'error' ? 'ref-tool-card-footer--error' : 'ref-tool-card-footer--success'}`}>
					<span className="ref-tool-card-footer-status">{step.timedOut ? '超时' : step.status === 'error' ? '失败' : '成功'}</span>
					{step.exitCode !== undefined ? <span className="ref-tool-card-footer-item">exit {step.exitCode}</span> : null}
					{step.durationMs !== undefined ? (
						<span className="ref-tool-card-footer-item">{(step.durationMs / 1000).toFixed(2)}s</span>
					) : null}
				</div>
			) : null}
		</div>
	);
}

/** 思考块：可折叠，默认展开 */
function ThinkingBlock({
	t,
	part,
	markdownRenderers,
}: {
	t: ChatUiT;
	part: ChatUiThinkingPart;
	markdownRenderers?: ChatUiMarkdownRenderers;
}): ReactNode {
	const [open, setOpen] = useState(!part.defaultCollapsed);
	const label = part.label ?? t('chatUi.thinking', '思考过程');
	return (
		<div className="ref-thought-block" data-state={open ? 'expanded' : 'collapsed'}>
			<button type="button" className="ref-thought-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
				<span className="ref-thought-head-indicator" aria-hidden />
				<span className="ref-thought-head-label">{label}</span>
				<Chevron open={open} />
			</button>
			{open ? (
				<div className="ref-thought-panel">
					<Markdown content={part.content} className="ref-thought-md-root" renderers={markdownRenderers} />
				</div>
			) : null}
		</div>
	);
}

/** 工具分组卡：可折叠，标题缺省展示「N 步」 */
function ToolGroupCard({ t, group }: { t: ChatUiT; group: ChatUiToolGroupPart }): ReactNode {
	const [open, setOpen] = useState(!group.defaultCollapsed);
	const label = group.label ?? t('chatUi.tool.steps', `${group.steps.length} 步`);
	return (
		<div className="ref-tool-group" data-open={open}>
			<button type="button" className="ref-tool-group-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
				<span className="ref-tool-group-title">{label}</span>
				<Chevron open={open} />
			</button>
			{open ? (
				<ul className="ref-tool-group-steps">
					{group.steps.map((step) => (
						<li key={step.id} className="ref-tool-group-step">
							<ToolStepCard t={t} step={step} />
						</li>
					))}
				</ul>
			) : null}
		</div>
	);
}

/** 用户附件条：缩略图或文件名，点击打开 */
function UserAttachments({
	attachments,
	onOpenImage,
}: {
	attachments: ChatUiAttachment[];
	onOpenImage?: (attachment: ChatUiAttachment) => void;
}): ReactNode {
	return (
		<div className="ref-msg-user-media">
			{attachments.map((attachment) => (
				<button
					key={attachment.id}
					type="button"
					className={`ref-msg-user-media-item is-${attachment.kind}`}
					title={attachment.name}
					aria-label={attachment.name}
					onClick={() => onOpenImage?.(attachment)}
				>
					{attachment.thumbnailUrl ? (
						<img className="ref-msg-user-media-thumb" src={attachment.thumbnailUrl} alt={attachment.name} />
					) : (
						<span className="ref-msg-user-media-file">{attachment.name}</span>
					)}
				</button>
			))}
		</div>
	);
}

/** 用户消息视图：sticky 靠右气泡 + 附件条 + 轮次动作 */
function UserMessageView({
	message,
	onOpenImage,
	actions,
}: {
	message: ChatUiUserMessage;
	onOpenImage?: (attachment: ChatUiAttachment) => void;
	actions: ReactNode;
}): ReactNode {
	const hasAttachments = Array.isArray(message.attachments) && message.attachments.length > 0;
	return (
		<div className="ref-msg-sticky-user-wrap">
			<div className="ref-msg-slot ref-msg-slot--user">
				{hasAttachments ? <UserAttachments attachments={message.attachments ?? []} onOpenImage={onOpenImage} /> : null}
				<button type="button" className={`ref-msg-user${message.editable ? ' is-editable' : ''}`}>
					<span className="ref-msg-user-rich">
						<span className="ref-msg-user-rich-text">{message.content}</span>
					</span>
				</button>
				{actions}
			</div>
		</div>
	);
}

/** 助手消息视图：按内容块渲染正文 / 思考 / 工具分组，并展示中止标记与动作 */
function AssistantMessageView({
	t,
	message,
	renderThinking,
	renderToolCard,
	markdownRenderers,
	actions,
}: {
	t: ChatUiT;
	message: ChatUiAssistantMessage;
	renderThinking?: (part: ChatUiThinkingPart) => ReactNode;
	renderToolCard?: (group: ChatUiToolGroupPart) => ReactNode;
	markdownRenderers?: ChatUiMarkdownRenderers;
	actions: ReactNode;
}): ReactNode {
	return (
		<div className="ref-msg-slot ref-msg-slot--assistant">
			<div className="ref-msg-assistant-body">
				{message.parts.map((part, index) => {
					if (part.kind === 'thinking') {
						return (
							<div key={part.id ?? `part-${index}`}>
								{renderThinking ? (
									renderThinking(part)
								) : (
									<ThinkingBlock t={t} part={part} markdownRenderers={markdownRenderers} />
								)}
							</div>
						);
					}
					if (part.kind === 'tool-group') {
						return (
							<div key={part.id ?? `part-${index}`}>
								{renderToolCard ? renderToolCard(part) : <ToolGroupCard t={t} group={part} />}
							</div>
						);
					}
					return <Markdown key={part.id ?? `part-${index}`} content={part.content} renderers={markdownRenderers} />;
				})}
			</div>
			{message.stopped ? (
				<div className={message.stopped === 'error' ? 'ref-msg-stopped is-error' : 'ref-msg-aborted-tag'}>
					{message.statusLabel ??
						(message.stopped === 'error'
							? t('chatUi.stopped.error', '生成失败')
							: t('chatUi.stopped.aborted', '已停止生成'))}
				</div>
			) : null}
			{actions}
		</div>
	);
}

/** 分隔行视图 */
function DividerRow({ label }: { label: string }): ReactNode {
	return (
		<div className="ref-side-conversation-divider" role="separator">
			<span className="ref-side-conversation-divider-label">{label}</span>
		</div>
	);
}

/** 消息列表组件：纯展示，所有状态与动作由宿主注入 */
export function MessageList({
	t,
	messages,
	actionsFor,
	onTurnAction,
	onOpenImage,
	renderThinking,
	renderToolCard,
	markdownRenderers,
	emptyTitle,
	emptyHint,
	streaming = false,
	className,
}: MessageListProps) {
	const rootClass = `ref-side-conversation-panel-body yuna-chat-messages${className ? ` ${className}` : ''}`;
	// 无可展示消息且非流式时展示空态卡
	if (messages.length === 0 && !streaming) {
		return (
			<div className={rootClass} role="log" aria-live="polite">
				<div className="ref-side-conversation-empty">
					<p className="ref-side-conversation-empty-title">
						{emptyTitle ?? t('chatUi.empty.title', '开始新的对话')}
					</p>
					<p className="ref-side-conversation-empty-hint">
						{emptyHint ?? t('chatUi.empty.hint', '在下方输入内容，随时开始提问')}
					</p>
				</div>
			</div>
		);
	}
	return (
		<div className={rootClass} role="log" aria-live="polite">
			{messages.map((message, index) => {
				if (message.kind === 'divider') {
					return <DividerRow key={message.id ?? `divider-${index}`} label={message.label} />;
				}
				// 轮次动作：仅用户与助手消息可注入
				const actions = actionsFor?.(message, index) ?? [];
				const ref: ChatUiMessageRef = { index, id: message.id, role: message.kind };
				// 动作节点：存在注入回调且动作非空时渲染
				const actionsNode =
					actions.length > 0 && onTurnAction ? (
						<TurnActions
							items={actions}
							ariaLabel={t('chatUi.turnActions', '轮次操作')}
							className={message.kind === 'assistant' ? 'ref-side-conversation-actions' : undefined}
							onRun={(action) => onTurnAction(action, ref)}
						/>
					) : null;
				const key = message.id ?? `${message.kind}-${index}`;
				return message.kind === 'user' ? (
					<UserMessageView key={key} message={message} onOpenImage={onOpenImage} actions={actionsNode} />
				) : (
					<AssistantMessageView
						key={key}
						t={t}
						message={message}
						renderThinking={renderThinking}
						renderToolCard={renderToolCard}
						markdownRenderers={markdownRenderers}
						actions={actionsNode}
					/>
				);
			})}
			{streaming ? (
				<div className="ref-msg-slot ref-msg-slot--assistant yuna-chat-pending-row">
					<span className="ref-bubble-pending" aria-hidden>
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-pending-dot" />
					</span>
				</div>
			) : null}
		</div>
	);
}

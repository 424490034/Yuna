// 侧边对话消息列表：历史列表与流式尾部拆分渲染；user 气泡与 assistant 正文外壳复用 conversation-shared 同口径组件；
// 滚动合帧且仅接近底部时跟随，避免逐帧强制布局
import { memo, useEffect, useMemo, useRef } from 'react';
import { ChatMarkdown } from '../../../../../../agent-chat/src/components/panel/ChatMarkdown';
import { TurnActionsBar } from '../../../../../../agent-chat/src/components/panel/TurnActionsBar';
import { AssistantMessageBody } from '../../../../../../agent-chat/src/components/conversation-shared/AssistantMessageBody';
import { UserMessageBubble } from '../../../../../../agent-chat/src/components/conversation-shared/UserMessageBubble';
import type { ComposerLineRange } from '../../../../../../agent-chat/src/utils/composerSegments';
import { isAsideChatMessage, type ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';
import type { SideLiveState } from '../../hooks/sideConversationChat/sideLiveStreamStore';
import type { TurnActionId, TurnActionMenuItem } from '../../../../../../agent-chat/src/utils/turnActionsCore';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

/** onFileClick 未注入时的占位回调（保持 UserMessageBubble 契约必填） */
const noopFileClick = () => undefined;

/** 助手正文内文件 chip 打开回调（与主对话同口径签名；未注入时不做交互） */
export type SideOpenAgentFile = (
	relPath: string,
	line?: number,
	end?: number,
	options?: { diff?: string | null; allowReviewActions?: boolean }
) => void;

/** 实时思考/分析元信息（与主对话 ChatMarkdown 同口径结构） */
export interface SideLiveThoughtMeta {
	/** 当前阶段 */
	phase: 'thinking' | 'streaming' | 'done';
	/** 已耗时（秒，量化后） */
	elapsedSeconds: number;
	/** 实时思考正文 */
	streamingThinking?: string;
}

/** 历史消息列表属性 */
interface SideHistoryMessagesProps {
	/** 本线程历史消息 */
	messages: ChatMessage[];
	/** 点击文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 点击粘贴附件 chip 预览全文（宿主穿透，选填） */
	onPasteClick?: (name: string, text: string, lines: number) => void;
	/** 助手正文内文件 chip 打开（宿主穿透，选填） */
	onAgentFileClick?: SideOpenAgentFile;
	/** 助手正文内命令点击执行（宿主穿透，选填） */
	onRunCommand?: (cmd: string) => void;
	/** 取指定消息的操作栏动作清单（缺省不渲染操作栏） */
	actionsFor?: (index: number) => TurnActionMenuItem[];
	/** 执行操作栏动作 */
	onRunAction?: (index: number, action: TurnActionId) => void;
	/** 操作栏无障碍名称 */
	actionsLabel: string;
}

/** 历史消息列表：仅 messages 变化时重建，流式更新不连带重建 */
const SideHistoryMessages = memo(function SideHistoryMessages({
	messages,
	onFileClick,
	onPasteClick,
	onAgentFileClick,
	onRunCommand,
	actionsFor,
	onRunAction,
	actionsLabel,
}: SideHistoryMessagesProps) {
	return (
		<>
			{messages.map((message, index) => {
				// info 旁注消息（起始上下文注入/后台任务等）不对应真实用户轮次，不渲染气泡
				if (isAsideChatMessage(message)) {
					return null;
				}
				// info 保留原始下标：操作栏按完整消息数组定位用户轮次
				const actions = actionsFor ? actionsFor(index) : [];
				return (
					<div
						key={message.id ?? `side-msg-${index}`}
						className={`ref-side-conversation-msg ref-side-conversation-msg--${message.role}`}
					>
						{message.role === 'user' ? (
							<UserMessageBubble
								content={message.content}
								parts={message.parts}
								onFileClick={onFileClick ?? noopFileClick}
								onPasteClick={onPasteClick}
							/>
						) : (
							<AssistantMessageBody>
								<ChatMarkdown
									content={message.content}
									thinking={message.thinking}
									agentUi
									onOpenAgentFile={onAgentFileClick}
									onRunCommand={onRunCommand}
								/>
							</AssistantMessageBody>
						)}
						{actions.length > 0 && onRunAction ? (
							<TurnActionsBar
								items={actions}
								ariaLabel={actionsLabel}
								className={message.role === 'assistant' ? 'ref-side-conversation-actions' : undefined}
								onRun={(action) => onRunAction(index, action)}
							/>
						) : null}
					</div>
				);
			})}
		</>
	);
});

/** 流式尾部属性 */
interface SideLiveTailProps {
	/** 流式正文 */
	text: string;
	/** 结构化实时块 */
	blocks: SideLiveState['blocks'];
	/** 工具预览 */
	toolPreview: SideLiveState['toolPreview'];
	/** 是否正在流式回复 */
	isStreaming: boolean;
	/** 实时思考/分析元信息（思考文本 + 耗时） */
	liveThoughtMeta: SideLiveThoughtMeta | null;
	/** 助手正文内文件 chip 打开（宿主穿透，选填） */
	onAgentFileClick?: SideOpenAgentFile;
	/** 助手正文内命令点击执行（宿主穿透，选填） */
	onRunCommand?: (cmd: string) => void;
}

/**
 * 流式尾部：仅在正文/块/预览/思考变化时重建。
 * 不启用逐帧打字机：写入已按 rAF 合帧，块渲染本身随帧推进即可平滑，
 * 去掉独立 60fps 循环可避免多会话并行时的渲染放大。
 */
const SideLiveTail = memo(function SideLiveTail({
	text,
	blocks,
	toolPreview,
	isStreaming,
	liveThoughtMeta,
	onAgentFileClick,
	onRunCommand,
}: SideLiveTailProps) {
	// info 等待首 token：无正文/无工具预览/无块/无分析输出时展示 pending 点
	const pendingEmpty =
		isStreaming &&
		text.trim() === '' &&
		toolPreview == null &&
		blocks.blocks.length === 0 &&
		liveThoughtMeta == null;
	if (!isStreaming) {
		return null;
	}
	return (
		<div className="ref-side-conversation-msg ref-side-conversation-msg--assistant">
			<AssistantMessageBody>
				{pendingEmpty ? (
					<span className="ref-bubble-pending" aria-hidden>
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-pending-dot" />
					</span>
				) : (
					<ChatMarkdown
						content={text}
						agentUi
						streamingToolPreview={toolPreview}
						showAgentWorking
						hidePendingActivityTextCluster
						liveAgentBlocksState={blocks}
						liveThoughtMeta={liveThoughtMeta}
						onOpenAgentFile={onAgentFileClick}
						onRunCommand={onRunCommand}
						skipPlanTodo
						// info 侧栏无独立过程行：单尾部内联展示分析/工具过程，避免分析期空白假死
						renderMode="all"
					/>
				)}
			</AssistantMessageBody>
		</div>
	);
});

/** 侧边对话消息列表属性 */
export interface SideConversationMessagesProps {
	/** 本线程历史消息 */
	messages: ChatMessage[];
	/** 流式尾部实时状态 */
	liveStream: SideLiveState;
	/** 是否正在流式回复 */
	isStreaming: boolean;
	/** 实时思考/分析元信息 */
	liveThoughtMeta: SideLiveThoughtMeta | null;
	/** 翻译函数 */
	t: TFunction;
	/** 点击文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 点击粘贴附件 chip 预览全文（宿主穿透，选填） */
	onPasteClick?: (name: string, text: string, lines: number) => void;
	/** 助手正文内文件 chip 打开（宿主穿透，选填） */
	onAgentFileClick?: SideOpenAgentFile;
	/** 助手正文内命令点击执行（宿主穿透，选填） */
	onRunCommand?: (cmd: string) => void;
	/** 取指定消息的操作栏动作清单（缺省不渲染操作栏） */
	actionsFor?: (index: number) => TurnActionMenuItem[];
	/** 执行操作栏动作 */
	onRunAction?: (index: number, action: TurnActionId) => void;
	/** 操作栏无障碍名称 */
	actionsLabel: string;
}

/** 距底部阈值（px）：小于该值视为贴底，自动跟滚 */
const STICK_BOTTOM_THRESHOLD = 24;

/** 空态 / 历史消息 / 流式尾块统一渲染；滚动合帧并遵循用户上滚 */
export const SideConversationMessages = memo(function SideConversationMessages({
	messages,
	liveStream,
	isStreaming,
	liveThoughtMeta,
	t,
	onFileClick,
	onPasteClick,
	onAgentFileClick,
	onRunCommand,
	actionsFor,
	onRunAction,
	actionsLabel,
}: SideConversationMessagesProps) {
	/** 滚动容器引用 */
	const scrollRef = useRef<HTMLDivElement | null>(null);
	/** 是否贴底跟随（用户上滚后关闭，回到底部重新开启） */
	const stickRef = useRef(true);
	/** 待触发的滚动帧句柄 */
	const frameRef = useRef<number | null>(null);
	/** 流式正文快照（effect 依赖用） */
	const liveText = liveStream.text;
	/** 可见消息（剔除旁注消息：避免起始上下文注入被当作已有对话展示） */
	const visibleMessages = useMemo(
		() => messages.filter((message) => !isAsideChatMessage(message)),
		[messages]
	);
	/** 上一条可见消息数快照（判定是否新增消息） */
	const prevCountRef = useRef(visibleMessages.length);
	/** 可见消息条数快照（effect 依赖用） */
	const count = visibleMessages.length;
	/** 末条可见消息角色（用户上滚时仅自己发送才强制跟滚） */
	const lastMessageRole = visibleMessages[visibleMessages.length - 1]?.role ?? null;

	// info 监听用户滚动：仅接近底部时开启自动跟滚
	useEffect(() => {
		const el = scrollRef.current;
		if (!el) {
			return undefined;
		}
		const handleScroll = (): void => {
			stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_BOTTOM_THRESHOLD;
		};
		el.addEventListener('scroll', handleScroll, { passive: true });
		return () => el.removeEventListener('scroll', handleScroll);
	}, []);

	// info 新增消息或流式正文增长时合帧滚动；用户上滚时仅自己发送消息才强制跟滚
	useEffect(() => {
		const countChanged = prevCountRef.current !== count;
		prevCountRef.current = count;
		if (!countChanged && !stickRef.current) {
			return;
		}
		// info 用户已上滚且新增的是助手消息：不打断阅读，待其回到底部再恢复跟滚
		if (countChanged && !stickRef.current && lastMessageRole !== 'user') {
			return;
		}
		if (frameRef.current !== null) {
			return;
		}
		frameRef.current = requestAnimationFrame(() => {
			frameRef.current = null;
			const el = scrollRef.current;
			if (el) {
				el.scrollTop = el.scrollHeight;
			}
			stickRef.current = true;
		});
	}, [count, liveText, lastMessageRole]);

	// info 卸载时清理挂起滚动帧
	useEffect(
		() => () => {
			if (frameRef.current !== null) {
				cancelAnimationFrame(frameRef.current);
				frameRef.current = null;
			}
		},
		[]
	);

	return (
		<div className="ref-side-conversation-panel-body" ref={scrollRef} role="log" aria-live="polite">
			{count === 0 && !isStreaming ? (
				<div className="ref-side-conversation-empty">
					<p className="ref-side-conversation-empty-title">{t('sideConversation.empty')}</p>
					<p className="ref-side-conversation-empty-hint">{t('sideConversation.emptyHint')}</p>
				</div>
			) : null}
			<SideHistoryMessages
				messages={messages}
				onFileClick={onFileClick}
				onPasteClick={onPasteClick}
				onAgentFileClick={onAgentFileClick}
				onRunCommand={onRunCommand}
				actionsFor={actionsFor}
				onRunAction={onRunAction}
				actionsLabel={actionsLabel}
			/>
			<SideLiveTail
				text={liveText}
				blocks={liveStream.blocks}
				toolPreview={liveStream.toolPreview}
				isStreaming={isStreaming}
				liveThoughtMeta={liveThoughtMeta}
				onAgentFileClick={onAgentFileClick}
				onRunCommand={onRunCommand}
			/>
		</div>
	);
});

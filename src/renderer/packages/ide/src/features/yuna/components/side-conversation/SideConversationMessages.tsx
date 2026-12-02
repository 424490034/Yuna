// 侧边对话消息列表：历史列表与流式尾部拆分渲染；user 气泡与 assistant 正文外壳复用 conversation-shared 同源组件；
// 滚动合帧且仅接近底部时跟随，避免逐帧强制布局
import { memo, useEffect, useRef } from 'react';
import { ChatMarkdown } from '../panel/ChatMarkdown';
import { AssistantMessageBody } from '../conversation-shared/AssistantMessageBody';
import { UserMessageBubble } from '../conversation-shared/UserMessageBubble';
import type { ComposerLineRange } from '../../utils/composerSegments';
import type { ChatMessage } from '../../types/threadTypes';
import type { SideLiveState } from '../../hooks/sideConversationChat/sideLiveStreamStore';
import type { TFunction } from '../../i18n';

/** onFileClick 未注入时的占位回调（保持 UserMessageBubble 契约必填） */
const noopFileClick = () => undefined;

/** 历史消息列表属性 */
interface SideHistoryMessagesProps {
	/** 本线程历史消息 */
	messages: ChatMessage[];
	/** 点击文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
}

/** 历史消息列表：仅 messages 变化时重建，流式更新不连带重建 */
const SideHistoryMessages = memo(function SideHistoryMessages({
	messages,
	onFileClick,
}: SideHistoryMessagesProps) {
	return (
		<>
			{messages.map((message, index) => (
				<div
					key={message.id ?? `side-msg-${index}`}
					className={`ref-side-conversation-msg ref-side-conversation-msg--${message.role}`}
				>
					{message.role === 'user' ? (
						<UserMessageBubble content={message.content} onFileClick={onFileClick ?? noopFileClick} />
					) : (
						<AssistantMessageBody>
							<ChatMarkdown content={message.content} thinking={message.thinking} agentUi />
						</AssistantMessageBody>
					)}
				</div>
			))}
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
}

/**
 * 流式尾部：仅在正文/块/预览变化时重建。
 * 不启用逐帧打字机：写入已按 rAF 合帧，块渲染本身随帧推进即可平滑，
 * 去掉独立 60fps 循环可避免多会话并行时的渲染放大。
 */
const SideLiveTail = memo(function SideLiveTail({
	text,
	blocks,
	toolPreview,
	isStreaming,
}: SideLiveTailProps) {
	// info 等待首 token：无正文/无工具预览/无块时展示 pending 点
	const pendingEmpty =
		isStreaming && text.trim() === '' && toolPreview == null && blocks.blocks.length === 0;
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
						skipPlanTodo
						renderMode="outcome"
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
	/** 翻译函数 */
	t: TFunction;
	/** 点击文件 chip 打开工作区文件（宿主穿透，选填） */
	onFileClick?: (relPath: string, lineRange?: ComposerLineRange) => void;
}

/** 距底部阈值（px）：小于该值视为贴底，自动跟滚 */
const STICK_BOTTOM_THRESHOLD = 24;

/** 空态 / 历史消息 / 流式尾块统一渲染；滚动合帧并遵循用户上滚 */
export const SideConversationMessages = memo(function SideConversationMessages({
	messages,
	liveStream,
	isStreaming,
	t,
	onFileClick,
}: SideConversationMessagesProps) {
	/** 滚动容器引用 */
	const scrollRef = useRef<HTMLDivElement | null>(null);
	/** 是否贴底跟随（用户上滚后关闭，回到底部重新开启） */
	const stickRef = useRef(true);
	/** 待触发的滚动帧句柄 */
	const frameRef = useRef<number | null>(null);
	/** 上一条消息数快照（判定是否新增消息） */
	const prevCountRef = useRef(messages.length);
	/** 流式正文快照（effect 依赖用） */
	const liveText = liveStream.text;
	/** 消息条数快照（effect 依赖用） */
	const count = messages.length;
	/** 末条消息角色（用户上滚时仅自己发送才强制跟滚） */
	const lastMessageRole = messages[messages.length - 1]?.role ?? null;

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
			<SideHistoryMessages messages={messages} onFileClick={onFileClick} />
			<SideLiveTail
				text={liveText}
				blocks={liveStream.blocks}
				toolPreview={liveStream.toolPreview}
				isStreaming={isStreaming}
			/>
		</div>
	);
});

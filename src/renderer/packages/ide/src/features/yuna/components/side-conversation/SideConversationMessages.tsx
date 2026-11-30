// 侧边对话消息列表：历史消息 + 流式尾部块；user 气泡与 assistant 正文外壳复用 conversation-shared 同源组件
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

/** 空态 / 历史消息 / 流式尾块统一渲染；正文更新时滚动到底部 */
export const SideConversationMessages = memo(function SideConversationMessages({
	messages,
	liveStream,
	isStreaming,
	t,
	onFileClick,
}: SideConversationMessagesProps) {
	/** 滚动容器引用（正文更新后滚到底部） */
	const scrollRef = useRef<HTMLDivElement | null>(null);
	/** 流式正文快照（effect 依赖用） */
	const liveText = liveStream.text;
	/** 消息条数快照（effect 依赖用） */
	const count = messages.length;
	/** 等待首 token：无正文/无工具预览时展示 pending 点 */
	const pendingEmpty =
		isStreaming &&
		liveText.trim() === '' &&
		liveStream.toolPreview == null &&
		liveStream.blocks.blocks.length === 0;

	// info 新消息或流式正文更新时滚动到底部
	useEffect(() => {
		const el = scrollRef.current;
		if (el) {
			el.scrollTop = el.scrollHeight;
		}
	}, [count, liveText]);

	return (
		<div className="ref-side-conversation-panel-body" ref={scrollRef} role="log" aria-live="polite">
			{count === 0 && !isStreaming ? (
				<div className="ref-side-conversation-empty">
					<p className="ref-side-conversation-empty-title">{t('sideConversation.empty')}</p>
					<p className="ref-side-conversation-empty-hint">{t('sideConversation.emptyHint')}</p>
				</div>
			) : null}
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
			{isStreaming ? (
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
								content={liveStream.text}
								agentUi
								streamingToolPreview={liveStream.toolPreview}
								showAgentWorking
								hidePendingActivityTextCluster
								liveAgentBlocksState={liveStream.blocks}
								skipPlanTodo
								renderMode="outcome"
								typewriter
							/>
						)}
					</AssistantMessageBody>
				</div>
			) : null}
		</div>
	);
});

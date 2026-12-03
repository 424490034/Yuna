/**
 * Harness worker 会话面板：工单卡展开后的只读执行会话镜像
 * 绑定 worker 真实线程（GET sessions 提供），消息 + 流式跟随，不铺写入入口
 */
import { useSideConversationChat } from '../../../yuna/hooks/sideConversationChat/useSideConversationChat';
import { ChatMarkdown } from '../../../yuna/components/panel/ChatMarkdown';
import { UserMessageBubble } from '../../../yuna/components/conversation-shared/UserMessageBubble';
import { useI18n } from '../../../yuna/i18n';
import type { YunaShellAPI } from '../../../yuna/types/yunaShell';

/** 最多回放的历史消息条数（执行会话只看尾部最近上下文） */
const TAIL_LIMIT = 30;

/** worker 会话面板属性 */
export interface HarnessWorkerSessionPanelProps {
	/** shell 通道 */
	shell: YunaShellAPI | undefined;
	/** worker 线程 id（GET sessions 提供；缺省提示未启动） */
	threadId: string | undefined;
	/** 工单标题（提示行） */
	ticketTitle: string;
}

/** worker 会话面板（展开后挂载；内部绑定线程流式订阅） */
export function HarnessWorkerSessionPanel({
	shell,
	threadId,
	ticketTitle,
}: HarnessWorkerSessionPanelProps) {
	const { t } = useI18n();
	/** worker 会话（消息 + 流式；不经全局 store） */
	const chat = useSideConversationChat({
		shell,
		threadId: threadId ?? null,
		deps: { t, defaultModel: '', modelEntries: [] },
	});
	// info 线程未建立：worker 尚未开跑
	if (!threadId) {
		return <div className="harness-workerpanel">执行会话尚未开始。</div>;
	}
	/** 只看尾部最近消息 */
	const tail = chat.messages.slice(-TAIL_LIMIT);
	return (
		<div className="harness-workerpanel">
			<div className="harness-workerpanel-head">
				<span>执行会话 · {ticketTitle}</span>
				{chat.isStreaming ? <span className="harness-workerpanel-live">执行中…</span> : null}
			</div>
			{tail.length === 0 && !chat.isStreaming ? (
				<div className="harness-workerpanel-empty">暂无会话记录。</div>
			) : null}
			{tail.map((message, index) =>
				message.role === 'assistant' ? (
					<div key={message.id ?? `w-${index}`} className="harness-workerpanel-row">
						<ChatMarkdown
							content={message.content}
							onOpenAgentFile={(): void => undefined}
						/>
					</div>
				) : (
					<div key={message.id ?? `w-${index}`} className="harness-workerpanel-row is-user">
						<UserMessageBubble content={message.content} onFileClick={(): void => undefined} />
					</div>
				),
			)}
			{chat.isStreaming && chat.liveStream.text ? (
				<div className="harness-workerpanel-row is-streaming">
					{chat.liveStream.text.slice(-400)}
				</div>
			) : null}
		</div>
	);
}

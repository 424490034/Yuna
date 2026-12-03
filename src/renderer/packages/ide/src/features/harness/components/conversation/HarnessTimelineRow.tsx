/**
 * Harness 时间线行：按 kind 分发渲染形态（用户气泡 / 助手正文 / 自动化折叠行 / 事件卡）
 * 从 HarnessConversationView 拆出，保持视图装配文件轻量
 */
import type { HarnessTimelineItem } from '../../hooks/useHarnessConversationTimeline';
import type { YunaShellAPI } from '../../../yuna/types/yunaShell';
import type { ChatMessage } from '../../../yuna/types/threadTypes';
import { UserMessageBubble } from '../../../yuna/components/conversation-shared/UserMessageBubble';
import { ChatMarkdown } from '../../../yuna/components/panel/ChatMarkdown';
import { HarnessEventCard } from './HarnessEventCards';

/** 时间线行属性 */
export interface HarnessTimelineRowProps {
	/** 时间线条目 */
	item: HarnessTimelineItem;
	/** 自动化轮次是否展开 */
	expanded: boolean;
	/** 切换自动化展开 */
	onToggleAutomation: (key: string) => void;
	/** 事件卡是否展开（执行会话） */
	cardExpanded: boolean;
	/** 切换事件卡展开 */
	onToggleCard: (key: string) => void;
	/** 文件 chip 点击 */
	onFileClick: (rel: string) => void;
	/** 打开控制台执行页 */
	onOpenExecution?: () => void;
	/** shell 通道（工单卡展开 worker 会话用） */
	shell?: YunaShellAPI | undefined;
	/** 工单 → worker 线程 id 映射 */
	workerThreadById?: Map<string, string>;
}

/** 时间线行（按 kind 分发渲染形态） */
export function TimelineRow({
	item,
	expanded,
	onToggleAutomation,
	cardExpanded,
	onToggleCard,
	onFileClick,
	onOpenExecution,
	shell,
	workerThreadById,
}: HarnessTimelineRowProps) {
	// info 用户消息（来自 trigger 事件或线程内注入）：完整气泡（parts 优先）
	if (item.kind === 'user') {
		return (
			<div className="harness-conv-row is-user">
				<UserMessageBubble content={item.text} onFileClick={onFileClick} />
			</div>
		);
	}
	// info 助手消息（orchestrator 回复）：Markdown 正文
	if (item.kind === 'assistant') {
		return (
			<div className="harness-conv-row is-assistant">
				<AssistantInline message={item.message} onFileClick={onFileClick} />
			</div>
		);
	}
	// info 自动化轮次（评估任务提示）：默认折叠一行，可展开
	if (item.kind === 'automation') {
		return (
			<div className="harness-conv-row is-auto">
				<button
					type="button"
					className="harness-conv-autoline"
					aria-expanded={expanded}
					onClick={() => onToggleAutomation(item.key)}
				>
					<span className="harness-conv-autoline-dot" aria-hidden />
					<span>{expanded ? '收起调度评估轮次' : '调度评估轮次（展开查看）'}</span>
				</button>
				{expanded ? <pre className="harness-conv-autotext">{item.text}</pre> : null}
			</div>
		);
	}
	// info 引擎事件卡
	return (
		<div className="harness-conv-row is-event">
			<HarnessEventCard
				event={item.event}
				onOpenExecution={onOpenExecution}
				shell={shell}
				workerThreadById={workerThreadById}
				expanded={cardExpanded}
				onToggle={() => onToggleCard(item.key)}
			/>
		</div>
	);
}

/** 助手消息内联渲染（Markdown 正文；失败轮保留终态标记） */
function AssistantInline({
	message,
	onFileClick,
}: {
	message: ChatMessage;
	onFileClick: (rel: string) => void;
}) {
	const failed = message.status === 'failed';
	// info onOpenAgentFile 签名兼容：忽略行号与选项参数，仅路由 rel 打开
	const openAgentFile = (relPath: string): void => onFileClick(relPath);
	return (
		<div className={`harness-conv-assistant${failed ? ' is-failed' : ''}`}>
			<ChatMarkdown content={message.content} onOpenAgentFile={openAgentFile} />
			{failed ? <span className="harness-conv-failnote">该轮次失败或被中止</span> : null}
		</div>
	);
}

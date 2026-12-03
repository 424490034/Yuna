/**
 * Harness 时间线行：按 kind 分发渲染形态（用户气泡 / 助手正文 / 自动化折叠行 / 事件卡）
 * 从 HarnessConversationView 拆出，保持视图装配文件轻量；消息行带悬浮操作栏
 */
import type { HarnessTimelineItem } from '../../hooks/useHarnessConversationTimeline';
import type { YunaShellAPI } from '../../../yuna/types/yunaShell';
import type { ChatMessage } from '../../../yuna/types/threadTypes';
import type { TurnActionId, TurnActionMenuItem } from '../../../yuna/utils/turnActionsCore';
import { UserMessageBubble } from '../../../yuna/components/conversation-shared/UserMessageBubble';
import { ChatMarkdown } from '../../../yuna/components/panel/ChatMarkdown';
import { TurnActionsBar } from '../../../yuna/components/panel/TurnActionsBar';
import { useI18n } from '../../../yuna/i18n';
import { IconRefresh } from '../../../yuna/components/common/icons';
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
	/** 已知斜杠命令名单（用户气泡 chip 渲染） */
	knownSlashCommands?: readonly string[];
	/** 助手消息命令卡「运行」（harness 无终端，填入 composer 草稿由用户确认发送） */
	onRunCommand?: (cmd: string) => void;
	/** 消息动作清单（chat.messages 下标寻址；非消息条目为空数组） */
	actions: TurnActionMenuItem[];
	/** 执行消息动作 */
	onAction: (action: TurnActionId) => void;
	/** 转工单重试目标文本（非用户条目为 null） */
	retryTicketText: string | null;
	/** 转工单重试执行中（busy 禁用按钮） */
	retryTicketBusy: boolean;
	/** 转工单重试（新工单走 intake 受理） */
	onRetryTicket: (text: string) => void;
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
	knownSlashCommands,
	onRunCommand,
	actions,
	onAction,
	retryTicketText,
	retryTicketBusy,
	onRetryTicket,
}: HarnessTimelineRowProps) {
	const { t } = useI18n();
	// info 用户消息（来自 trigger 事件或线程内注入）：完整气泡（parts 优先 + 斜杠/技能 chip）+ 悬浮操作栏
	if (item.kind === 'user') {
		return (
			<div className="harness-conv-row is-user">
				<UserMessageBubble
					content={item.text}
					parts={item.parts}
					knownSlashCommands={knownSlashCommands}
					onFileClick={onFileClick}
				/>
				<TurnActionsBar
					items={actions}
					onRun={onAction}
					ariaLabel={t('agent.turnActions.menu')}
					className="harness-turn-actions"
					extraActions={
						retryTicketText ? (
							<button
								type="button"
								className="ref-turn-actions__btn"
								title={t('agent.turnActions.retryTicket')}
								aria-label={t('agent.turnActions.retryTicket')}
								disabled={retryTicketBusy}
								onClick={() => onRetryTicket(retryTicketText)}
							>
								<IconRefresh />
							</button>
						) : null
					}
				/>
			</div>
		);
	}
	// info 助手消息（orchestrator 回复）：Agent 模式 Markdown（思考卡/工具卡/图表 widget）+ 悬浮操作栏
	if (item.kind === 'assistant') {
		return (
			<div className="harness-conv-row is-assistant">
				<AssistantInline
					message={item.message}
					onFileClick={onFileClick}
					onRunCommand={onRunCommand}
				/>
				<TurnActionsBar
					items={actions}
					onRun={onAction}
					ariaLabel={t('agent.turnActions.menu')}
					className="harness-turn-actions"
				/>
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
					<span>
						{expanded ? '收起调度评估轮次' : '调度评估轮次（展开查看）'}
					</span>
				</button>
				{expanded ? (
					<pre className="harness-conv-autotext">{item.text}</pre>
				) : null}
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

/** 助手消息内联渲染（Agent 模式正文；失败轮保留终态标记） */
function AssistantInline({
	message,
	onFileClick,
	onRunCommand,
}: {
	message: ChatMessage;
	onFileClick: (rel: string) => void;
	onRunCommand?: (cmd: string) => void;
}) {
	const failed = message.status === 'failed';
	// info onOpenAgentFile 签名兼容：忽略行号与选项参数，仅路由 rel 打开
	const openAgentFile = (relPath: string): void => onFileClick(relPath);
	return (
		<div className={`harness-conv-assistant${failed ? ' is-failed' : ''}`}>
			<ChatMarkdown
				content={message.content}
				thinking={message.thinking}
				agentUi
				onOpenAgentFile={openAgentFile}
				// info 命令卡运行：harness 无终端会话，填入草稿由用户确认后发送
				onRunCommand={onRunCommand}
			/>
			{failed ? (
				<span className="harness-conv-failnote">该轮次失败或被中止</span>
			) : null}
		</div>
	);
}

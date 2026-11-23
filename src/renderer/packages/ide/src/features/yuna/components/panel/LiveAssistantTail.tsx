/**
 * live assistant 尾部行：独立订阅 streamingStore，按 delta 只重渲染自身，
 * 历史消息行不因流式 chunk 重建。preflight/assistant 两种变体复用既有消息 DOM。
 */

import { memo, type RefObject } from 'react';
import { ChatMarkdown } from './ChatMarkdown';
import type { ComposerMode } from '../menus/ComposerPlusMenu';
import type { TFunction } from '../../i18n';
import {
	useLiveAssistantBlocks,
	useStreaming,
	useStreamingThinking,
	useStreamingToolPreview,
	useThinkingTick,
} from '../../utils/streamingStore';
import { assistantMessageUsesAgentToolProtocol } from '../../utils/agentChatSegments';

/** live 行动作区与过程区两种渲染变体 */
export type LiveAssistantTailVariant = 'preflight' | 'assistant';

export type LiveAssistantTailProps = {
	variant: LiveAssistantTailVariant;
	t: TFunction;
	composerMode: ComposerMode;
	awaitingReply: boolean;
	awaitingAsyncWork: boolean;
	hasActiveSubAgent: boolean;
	workspace: string | null;
	/** 最新轮补高：仅进行中回合生效 */
	activeTurnFocusFillPx: number;
	revertedFiles: ReadonlySet<string>;
	revertedChangeKeys: ReadonlySet<string>;
	streamStartedAtRef: RefObject<number | null>;
	firstTokenAtRef: RefObject<number | null>;
	onOpenAgentConversationFile: (
		rel: string,
		line?: number,
		end?: number,
		options?: { diff?: string | null; allowReviewActions?: boolean }
	) => void;
	onRunCommand: (cmd: string) => void;
	onStopAwaitingAsyncWork?: () => void;
	onPreflightLayoutChange: () => void;
	shouldInstantTogglePreflight: () => boolean;
};

/**
 * live 助手尾部：内部订阅正文/思考/工具预览/块，父级只在「是否有 live」翻转时重渲染。
 * memo 保证父级因滚动/测量等无关状态重渲染时，无内容变化则整体跳过。
 */
export const LiveAssistantTail = memo(function LiveAssistantTail({
	variant,
	t,
	composerMode,
	awaitingReply,
	awaitingAsyncWork,
	hasActiveSubAgent,
	workspace,
	activeTurnFocusFillPx,
	revertedFiles,
	revertedChangeKeys,
	streamStartedAtRef,
	firstTokenAtRef,
	onOpenAgentConversationFile,
	onRunCommand,
	onStopAwaitingAsyncWork,
	onPreflightLayoutChange,
	shouldInstantTogglePreflight,
}: LiveAssistantTailProps) {
	// info 独立订阅：delta 只驱动本组件，不触发历史消息列表重建
	const streaming = useStreaming();
	const streamingThinking = useStreamingThinking();
	const streamingToolPreview = useStreamingToolPreview();
	const liveAssistantBlocks = useLiveAssistantBlocks();
	// info thinking 心跳：仅在思考阶段驱动耗时文案每秒刷新（订阅成立即可）
	useThinkingTick();

	const isAgentLayout = composerMode === 'agent' || composerMode === 'plan';
	// info 本回合已结束、只剩后台任务：不再按「正在生成」渲染
	const awaitingAsyncWorkHere =
		awaitingReply && awaitingAsyncWork && composerMode !== 'team';
	const agentOrPlanStreaming =
		isAgentLayout && awaitingReply && !awaitingAsyncWorkHere;

	// info live 思考耗时：思考阶段按秒跳动，流式阶段取首 token 耗时
	let liveThoughtMeta: {
		phase: 'thinking' | 'streaming';
		elapsedSeconds: number;
		streamingThinking: string;
	} | null = null;
	const startedAt = streamStartedAtRef.current;
	if (awaitingReply && composerMode !== 'team' && startedAt != null) {
		const hasOutput =
			streaming.trim().length > 0 ||
			streamingToolPreview != null ||
			(agentOrPlanStreaming && liveAssistantBlocks.blocks.length > 0);
		const phase: 'thinking' | 'streaming' = hasOutput ? 'streaming' : 'thinking';
		const firstTokenAt = firstTokenAtRef.current;
		const elapsed =
			phase === 'thinking'
				? Math.max(0, (Date.now() - startedAt) / 1000)
				: firstTokenAt != null
					? Math.max(0, (firstTokenAt - startedAt) / 1000)
					: Math.max(0, (Date.now() - startedAt) / 1000);
		liveThoughtMeta = {
			phase,
			elapsedSeconds: elapsed,
			streamingThinking,
		};
	}

	// info 过程区变体：仅 agent/plan 拆分布局下渲染
	if (variant === 'preflight') {
		if (!isAgentLayout) {
			return null;
		}
		return (
			<div className="ref-msg-slot ref-msg-slot--assistant ref-msg-slot--preflight">
				<div className="ref-msg-assistant-body">
					<ChatMarkdown
						content={streaming}
						agentUi
						planUi={composerMode === 'plan'}
						workspaceRoot={workspace}
						onOpenAgentFile={onOpenAgentConversationFile}
						onRunCommand={onRunCommand}
						streamingToolPreview={agentOrPlanStreaming ? streamingToolPreview : null}
						showAgentWorking={agentOrPlanStreaming}
						hidePendingActivityTextCluster
						liveAgentBlocksState={agentOrPlanStreaming ? liveAssistantBlocks : null}
						liveThoughtMeta={agentOrPlanStreaming ? liveThoughtMeta : null}
						revertedPaths={revertedFiles}
						revertedChangeKeys={revertedChangeKeys}
						skipPlanTodo
						awaitingAsyncWork={awaitingAsyncWorkHere}
						onStopAwaitingAsyncWork={onStopAwaitingAsyncWork}
						renderMode="preflight"
						preserveLivePreflight={agentOrPlanStreaming}
						typewriter={agentOrPlanStreaming && awaitingReply}
						shouldInstantTogglePreflight={shouldInstantTogglePreflight}
						onPreflightLayoutChange={onPreflightLayoutChange}
					/>
				</div>
			</div>
		);
	}

	// info 空正文等待态：尚未产出任何内容时展示 pending/执行中指示
	const pendingEmptyAssistant =
		streaming.trim() === '' && awaitingReply && streamingToolPreview == null;
	const agentWorkingEmptyAssistant =
		pendingEmptyAssistant &&
		agentOrPlanStreaming &&
		(liveAssistantBlocks.blocks.length > 0 || liveThoughtMeta != null);
	const assistantTurnFocusFillPx = awaitingReply ? activeTurnFocusFillPx : 0;
	const useAgentSplit =
		isAgentLayout || assistantMessageUsesAgentToolProtocol(streaming);

	return (
		<div className="ref-msg-slot ref-msg-slot--assistant">
			<div className="ref-msg-assistant-body">
				{agentWorkingEmptyAssistant ? (
					// info 工具执行期等待指示：避免 outcome 气泡空白
					<span className="ref-bubble-working" aria-live="polite">
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-pending-dot" />
						<span className="ref-bubble-working-text">
							{hasActiveSubAgent ? t('app.assistantWorking') : t('app.assistantWorkingTools')}
						</span>
					</span>
				) : pendingEmptyAssistant ? (
					<>
						<span className="ref-bubble-pending" aria-hidden>
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-pending-dot" />
						</span>
						{assistantTurnFocusFillPx > 0 ? (
							<div
								className="ref-md-root ref-md-root--agent-chat"
								data-turn-focus-fill-px={String(assistantTurnFocusFillPx)}
								style={{ paddingBottom: `${assistantTurnFocusFillPx}px` }}
								aria-hidden
							/>
						) : null}
					</>
				) : (
					<ChatMarkdown
						content={streaming}
						agentUi={useAgentSplit}
						assistantBubbleVariant="default"
						planUi={composerMode === 'plan'}
						workspaceRoot={workspace}
						onOpenAgentFile={onOpenAgentConversationFile}
						onRunCommand={onRunCommand}
						streamingToolPreview={agentOrPlanStreaming ? streamingToolPreview : null}
						showAgentWorking={agentOrPlanStreaming}
						hidePendingActivityTextCluster
						liveAgentBlocksState={agentOrPlanStreaming ? liveAssistantBlocks : null}
						liveThoughtMeta={agentOrPlanStreaming ? liveThoughtMeta : null}
						revertedPaths={revertedFiles}
						revertedChangeKeys={revertedChangeKeys}
						skipPlanTodo
						renderMode={useAgentSplit ? 'outcome' : 'all'}
						typewriter={awaitingReply}
						turnFocusFillPx={assistantTurnFocusFillPx}
					/>
				)}
			</div>
		</div>
	);
});

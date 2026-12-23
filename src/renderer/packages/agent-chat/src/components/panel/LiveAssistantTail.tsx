/** live assistant 尾部行：独立订阅 streamingStore，按 delta 只重渲染自身。 */
import { memo, useDeferredValue, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { ChatMarkdown } from './ChatMarkdown';
import type { ComposerMode } from '../menus/ComposerPlusMenu';
import type { TFunction } from '../../i18n';
import { useLiveRequestStatusText } from '../../hooks/useRequestStatusText';
import {
	useLiveAssistantBlocks,
	useStreaming,
	useStreamingThinking,
	useStreamingToolPreview,
	useThinkingTick,
} from '../../utils/streamingStore';
import { assistantMessageUsesAgentToolProtocol } from '../../utils/agentChatSegments';
import {
	isSameLiveTailFrame,
	quantizeThoughtElapsed,
	type LiveTailFrameData,
} from '../../utils/liveTailFrameGate';

/** live 行动作区与过程区两种渲染变体 */
export type LiveAssistantTailVariant = 'preflight' | 'assistant';

export type LiveAssistantTailProps = {
	variant: LiveAssistantTailVariant;
	t: TFunction;
	/** 当前会话线程 id：过程区壳头据此读取请求诊断状态 */
	threadId: string | null;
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

/** live 助手尾部：内部订阅正文/思考/工具预览/块，父级无关重渲染由 memo 跳过。 */
export const LiveAssistantTail = memo(function LiveAssistantTail({
	variant,
	t,
	threadId,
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
	const streamingSource = useStreaming();
	const streamingThinkingSource = useStreamingThinking();
	const streamingToolPreviewSource = useStreamingToolPreview();
	const liveAssistantBlocksSource = useLiveAssistantBlocks();
	// info 四源合并为单一快照再统一降级：多个 useDeferredValue 可能落在不同 commit，
	// 交错帧会互相撕裂（正文已更新而思考/工具预览还是旧帧），同 commit 更新才保持一致
	const liveTailSource = useMemo(
		() => ({
			streaming: streamingSource,
			streamingThinking: streamingThinkingSource,
			streamingToolPreview: streamingToolPreviewSource,
			liveAssistantBlocks: liveAssistantBlocksSource,
		}),
		[streamingSource, streamingThinkingSource, streamingToolPreviewSource, liveAssistantBlocksSource]
	);
	// info 流式内容降为可中断渲染：输入/滚动等紧急更新优先，markdown 解析落后一拍不阻塞输入
	const { streaming, streamingThinking, streamingToolPreview, liveAssistantBlocks } =
		useDeferredValue(liveTailSource);
	// info thinking 心跳：仅在思考阶段驱动耗时文案每秒刷新（订阅成立即可）
	useThinkingTick();
	// info 请求诊断状态：并入过程区壳头括号（不再单独占一行）；仅过程区变体需要
	const requestStatusNote = useLiveRequestStatusText(
		variant === 'preflight' ? threadId : null,
		variant === 'preflight' && awaitingReply,
		t
	);

	const isAgentLayout = composerMode === 'agent' || composerMode === 'plan';
	// info 本回合已结束、只剩后台任务：不再按「正在生成」渲染
	const awaitingAsyncWorkHere =
		awaitingReply && awaitingAsyncWork && composerMode !== 'team';
	const agentOrPlanStreaming = isAgentLayout && awaitingReply && !awaitingAsyncWorkHere;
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
			// info 量化到可见精度：秒数未变时指纹不变，跳过尾部重建
			elapsedSeconds: quantizeThoughtElapsed(elapsed),
			streamingThinking,
		};
	}
	// info 尾部渲染指纹：覆盖影响输出的全部数据，指纹等价时直接复用上次节点
	const frame: LiveTailFrameData = {
		variant,
		composerMode,
		awaitingReply,
		awaitingAsyncWork: awaitingAsyncWorkHere,
		agentStreaming: agentOrPlanStreaming,
		hasActiveSubAgent,
		workspace,
		focusFillPx: activeTurnFocusFillPx,
		thoughtPhase: liveThoughtMeta?.phase ?? 'none',
		thoughtElapsed: liveThoughtMeta?.elapsedSeconds ?? 0,
		thoughtStreamingThinking: liveThoughtMeta?.streamingThinking ?? '',
		streaming,
		streamingThinking,
		requestStatus: requestStatusNote,
		toolPreview: streamingToolPreview,
		liveBlocks: liveAssistantBlocks,
		revertedFiles,
		revertedChangeKeys,
		callbacks: [
			t,
			onOpenAgentConversationFile,
			onRunCommand,
			onStopAwaitingAsyncWork,
			onPreflightLayoutChange,
			shouldInstantTogglePreflight,
		],
	};
	const frameRef = useRef<{ frame: LiveTailFrameData; node: ReactNode } | null>(null);
	const sameFrame = frameRef.current != null && isSameLiveTailFrame(frameRef.current.frame, frame);

	// info 过程区变体：仅 agent/plan 拆分布局下渲染
	const buildTailNode = (): ReactNode => {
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
							typewriter={agentOrPlanStreaming && awaitingReply}
							shouldInstantTogglePreflight={shouldInstantTogglePreflight}
							onPreflightLayoutChange={onPreflightLayoutChange}
							preflightStatusNote={requestStatusNote ?? undefined}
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
	};

	if (sameFrame && frameRef.current) {
		return frameRef.current.node;
	}
	const node = buildTailNode();
	frameRef.current = { frame, node };
	return node;
});

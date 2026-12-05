/**
 * Harness 流式尾部：复刻主对话 LiveAssistantTail 的 assistant 变体渲染，
 * 数据源改为侧边会话本地流式槽（thinking / 工具预览 / live 块），
 * 借 ChatMarkdown 分发思考卡、工具预览卡、live 工具块与 dynamic-ui 流式渐进 widget。
 */
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChatMarkdown } from '../../../yuna/components/panel/ChatMarkdown';
import type { TFunction } from '../../../yuna/i18n';
import type { SideLiveState } from '../../../yuna/hooks/sideConversationChat/sideLiveStreamStore';
import {
	isSameLiveTailFrame,
	quantizeThoughtElapsed,
	type LiveTailFrameData,
} from '../../../yuna/utils/liveTailFrameGate';

/** 流式尾部属性 */
export interface HarnessLiveTailProps {
	/** 翻译函数 */
	t: TFunction;
	/** 本地流式槽快照（thinking / toolPreview / blocks） */
	live: SideLiveState;
	/** 是否等待回复（流式中） */
	awaitingReply: boolean;
	/** 回合开始时间戳（毫秒；null 表示未记录） */
	startedAt: number | null;
	/** 首 token 时间戳（毫秒；null 表示尚未产出正文） */
	firstTokenAt: number | null;
	/** 文件 chip 点击打开 */
	onOpenAgentFile: (rel: string) => void;
	/** 命令卡「运行」（填入草稿） */
	onRunCommand?: (cmd: string) => void;
}

/** thinking 心跳：仅思考阶段每秒驱动耗时文案刷新 */
function useThinkingHeartbeat(active: boolean): void {
	const [, setTick] = useState(0);
	useEffect(() => {
		if (!active) {
			return undefined;
		}
		const timer = setInterval(() => {
			setTick((prev) => prev + 1);
		}, 1000);
		return () => {
			clearInterval(timer);
		};
	}, [active]);
}

/** Harness 流式尾部组件 */
export const HarnessLiveTail = memo(function HarnessLiveTail({
	t,
	live,
	awaitingReply,
	startedAt,
	firstTokenAt,
	onOpenAgentFile,
	onRunCommand,
}: HarnessLiveTailProps) {
	// info 思考阶段（无正文/工具预览/块产出）时启用心跳，驱动「用时 Xs」逐秒刷新
	const hasOutput =
		live.text.trim().length > 0 || live.toolPreview != null || live.blocks.blocks.length > 0;
	const thinkingPhase = awaitingReply && !hasOutput;
	useThinkingHeartbeat(thinkingPhase);

	// info live 思考耗时：思考阶段按秒跳动，流式阶段取首 token 耗时（与主对话 liveThoughtMeta 同构）
	const liveThoughtMeta = (() => {
		if (!awaitingReply || startedAt == null) {
			return null;
		}
		const phase: 'thinking' | 'streaming' = hasOutput ? 'streaming' : 'thinking';
		const elapsed =
			phase === 'streaming' && firstTokenAt != null
				? Math.max(0, (firstTokenAt - startedAt) / 1000)
				: Math.max(0, (Date.now() - startedAt) / 1000);
		return {
			phase,
			// info 量化到可见精度：秒数未变时指纹不变，跳过尾部重建
			elapsedSeconds: quantizeThoughtElapsed(elapsed),
			streamingThinking: live.thinking,
		};
	})();

	/** 渲染指纹：覆盖影响输出的全部数据，等价帧直接复用上次节点 */
	const frame: LiveTailFrameData = {
		variant: 'harness-assistant',
		composerMode: 'agent',
		awaitingReply,
		awaitingAsyncWork: false,
		agentStreaming: awaitingReply,
		hasActiveSubAgent: false,
		workspace: null,
		focusFillPx: 0,
		thoughtPhase: liveThoughtMeta?.phase ?? 'none',
		thoughtElapsed: liveThoughtMeta?.elapsedSeconds ?? 0,
		thoughtStreamingThinking: live.thinking,
		streaming: live.text,
		streamingThinking: live.thinking,
		toolPreview: live.toolPreview,
		liveBlocks: live.blocks,
		revertedFiles: null,
		revertedChangeKeys: null,
		callbacks: [t, onOpenAgentFile, onRunCommand],
	};
	const frameRef = useRef<{ frame: LiveTailFrameData; node: ReactNode } | null>(null);
	const sameFrame = frameRef.current != null && isSameLiveTailFrame(frameRef.current.frame, frame);

	const buildTailNode = (): ReactNode => {
		// info 空正文等待态：思考未产出文本/无工具块 → 执行中指示或 pending 三点；
		// info 已有思考文本或工具块 → 交给 ChatMarkdown（thinking 卡 / live 块渲染）
		const pendingEmpty = live.text.trim() === '' && live.toolPreview == null;
		const thinkingStarted =
			live.thinking.trim() !== '' || live.blocks.blocks.length > 0 || liveThoughtMeta != null;
		if (pendingEmpty && !thinkingStarted) {
			return (
				<div className="ref-msg-slot ref-msg-slot--assistant">
					<div className="ref-msg-assistant-body">
						<span className="ref-bubble-pending" aria-hidden>
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-pending-dot" />
						</span>
					</div>
				</div>
			);
		}
		if (pendingEmpty && live.thinking.trim() === '' && live.blocks.blocks.length === 0) {
			return (
				<div className="ref-msg-slot ref-msg-slot--assistant">
					<div className="ref-msg-assistant-body">
						<span className="ref-bubble-working" aria-live="polite">
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-pending-dot" />
							<span className="ref-bubble-working-text">{t('app.assistantWorkingTools')}</span>
						</span>
					</div>
				</div>
			);
		}
		return (
			<div className="ref-msg-slot ref-msg-slot--assistant">
				<div className="ref-msg-assistant-body">
					<ChatMarkdown
						content={live.text}
						agentUi
						assistantBubbleVariant="default"
						onOpenAgentFile={onOpenAgentFile}
						onRunCommand={onRunCommand}
						streamingToolPreview={awaitingReply ? live.toolPreview : null}
						showAgentWorking={awaitingReply}
						hidePendingActivityTextCluster
						liveAgentBlocksState={awaitingReply ? live.blocks : null}
						liveThoughtMeta={awaitingReply ? liveThoughtMeta : null}
						skipPlanTodo
						renderMode="outcome"
						typewriter={awaitingReply}
					/>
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

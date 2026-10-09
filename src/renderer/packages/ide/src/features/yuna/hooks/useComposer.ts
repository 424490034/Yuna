import { readLocal, writeLocal } from '../utils/localStore';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useRef } from 'react';
import { type ComposerMode } from '../components/menus/ComposerPlusMenu';
import { segmentsContentKey, type ComposerSegment } from '../utils/composerSegments';
import { streamingStore } from '../utils/streamingStore';

const COMPOSER_MODE_KEY = 'yuna:composer-mode-v1';

/** 尚无会话（空态输入框）对应的草稿槽键 */
const NO_THREAD_DRAFT_KEY = '';

function readComposerMode(): ComposerMode {
	try {
		if (typeof window === 'undefined') return 'agent';
		const v = readLocal(COMPOSER_MODE_KEY);
		if (v === 'agent' || v === 'plan' || v === 'team' || v === 'debug' || v === 'ask') return v;
	} catch {
		/* ignore */
	}
	return 'agent';
}

function writeComposerMode(m: ComposerMode) {
	try {
		writeLocal(COMPOSER_MODE_KEY, m);
	} catch {
		/* ignore */
	}
}

/**
 * 管理 Composer 域状态：输入片段、模式、附件错误、流式预览、live blocks、工具/错误对话框。
 * 传入 threadId 时额外按会话归档输入草稿：切换会话保留内容，切回时回显。
 */
export function useComposer(threadId: string | null = null) {
	const [composerSegments, setComposerSegments] = useState<ComposerSegment[]>([]);
	/** 内联编辑已发送消息时专用，与底部输入框互不共享 */
	const [inlineResendSegments, setInlineResendSegments] = useState<ComposerSegment[]>([]);

	/** 按会话归档的输入草稿（仅内存；键为会话 id，空态用 NO_THREAD_DRAFT_KEY） */
	const composerDraftsRef = useRef<Map<string, ComposerSegment[]>>(new Map());
	/** 当前草稿槽对应的键（undefined 表示尚未登记，用于跳过首次挂载） */
	const composerDraftSlotRef = useRef<string | undefined>(undefined);
	/** 输入片段的渲染期镜像：切换会话时读取「离开会话」的草稿，避免同批次重置丢内容 */
	const composerSegmentsRef = useRef<ComposerSegment[]>(composerSegments);
	composerSegmentsRef.current = composerSegments;

	// info 会话切换时按会话 id 归档/回显输入草稿：
	// info 离开会话把当前内容写回旧槽，进入会话读回目标槽；内容一致则跳过，避免巨型组件空转；
	// info 用 useLayoutEffect（commit 后同步执行）让回显在同一帧完成，不闪一帧旧文本。
	useLayoutEffect(() => {
		const nextSlot = threadId ?? NO_THREAD_DRAFT_KEY;
		const prevSlot = composerDraftSlotRef.current;
		if (prevSlot === nextSlot) {
			return;
		}
		if (prevSlot !== undefined) {
			composerDraftsRef.current.set(prevSlot, composerSegmentsRef.current);
		}
		composerDraftSlotRef.current = nextSlot;
		const draft = composerDraftsRef.current.get(nextSlot) ?? [];
		if (segmentsContentKey(draft) !== segmentsContentKey(composerSegmentsRef.current)) {
			// info 焦点仍在输入框时，ComposerRichInput 的聚焦白名单会拦截这次“外部替换”写回，
			// info 导致 DOM 停留旧会话文本；会话切换先移出焦点，保证目标草稿可靠回显。
			const active =
				typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
			if (active?.closest?.('.ref-composer-rich-input')) {
				active.blur();
			}
			setComposerSegments(draft);
		}
	}, [threadId]);

	const [composerMode, setComposerMode] = useState<ComposerMode>(() => readComposerMode());

	// composerMode 变化时持久化
	useEffect(() => {
		writeComposerMode(composerMode);
	}, [composerMode]);

	const [composerAttachErr, setComposerAttachErr] = useState<string | null>(null);
	const composerAttachErrTimerRef = useRef<number | null>(null);

	const streamingToolPreviewClearTimerRef = useRef<number | null>(null);

	/**
	 * streaming / streamingThinking / streamingToolPreview / liveAssistantBlocks 均已迁到
	 * 外部 store，避免每个 token 触发 App 顶层重渲染；此处仅暴露稳定引用的写入器给订阅器使用。
	 */
	const setStreamingThinking = useMemo(
		() => streamingStore.setStreamingThinking,
		[]
	);
	const setStreamingToolPreview = useMemo(
		() => streamingStore.setStreamingToolPreview,
		[]
	);
	const setLiveAssistantBlocks = useMemo(
		() => streamingStore.setLiveAssistantBlocks,
		[]
	);

	const [toolApprovalRequest, setToolApprovalRequest] = useState<{
		approvalId: string;
		toolName: string;
		command?: string;
		path?: string;
		/** 子任务审批标识（存在时弹窗标注「来自子任务」） */
		agentId?: string;
	} | null>(null);

	const [mistakeLimitRequest, setMistakeLimitRequest] = useState<{
		recoveryId: string;
		consecutiveFailures: number;
		threshold: number;
	} | null>(null);

	/** 首包预警决策请求（主进程 120s 预警到点下发；弹窗询问继续等待/立即终止） */
	const [firstChunkGateRequest, setFirstChunkGateRequest] = useState<{
		gateId: string;
		warnMs: number;
		terminateMs: number;
	} | null>(null);

	// ── 操作 ──────────────────────────────────────────────────────────────────

	const clearStreamingToolPreviewNow = useCallback(() => {
		if (streamingToolPreviewClearTimerRef.current !== null) {
			window.clearTimeout(streamingToolPreviewClearTimerRef.current);
			streamingToolPreviewClearTimerRef.current = null;
		}
		streamingStore.setStreamingToolPreview(null);
	}, []);

	const resetLiveAgentBlocks = useCallback(() => {
		streamingStore.resetLiveBlocks();
	}, []);

	const flashComposerAttachErr = useCallback((msg: string) => {
		if (composerAttachErrTimerRef.current !== null) {
			window.clearTimeout(composerAttachErrTimerRef.current);
		}
		setComposerAttachErr(msg);
		composerAttachErrTimerRef.current = window.setTimeout(() => {
			setComposerAttachErr(null);
			composerAttachErrTimerRef.current = null;
		}, 4200);
	}, []);

	/** 切换工作区时重置 Composer 域状态（切走前先归档当前草稿，切回工作区仍可回显） */
	const resetComposerState = useCallback(() => {
		const slot = composerDraftSlotRef.current;
		if (slot !== undefined) {
			composerDraftsRef.current.set(slot, composerSegmentsRef.current);
		}
		// info 工作区切换必然把当前会话重置为空态，草稿槽同步切到空态槽，避免被后续切换 effect 覆盖
		composerDraftSlotRef.current = NO_THREAD_DRAFT_KEY;
		setComposerSegments([]);
		setInlineResendSegments([]);
		streamingStore.setStreamingThinking('');
		clearStreamingToolPreviewNow();
		resetLiveAgentBlocks();
		setToolApprovalRequest(null);
		setMistakeLimitRequest(null);
		setFirstChunkGateRequest(null);
	}, [clearStreamingToolPreviewNow, resetLiveAgentBlocks]);

	return {
		composerSegments,
		setComposerSegments,
		inlineResendSegments,
		setInlineResendSegments,
		composerMode,
		setComposerMode,
		composerAttachErr,
		setComposerAttachErr,
		composerAttachErrTimerRef,
		setStreamingThinking,
		setStreamingToolPreview,
		streamingToolPreviewClearTimerRef,
		setLiveAssistantBlocks,
		toolApprovalRequest,
		setToolApprovalRequest,
		mistakeLimitRequest,
		setMistakeLimitRequest,
		firstChunkGateRequest,
		setFirstChunkGateRequest,
		clearStreamingToolPreviewNow,
		resetLiveAgentBlocks,
		flashComposerAttachErr,
		resetComposerState,
	};
}

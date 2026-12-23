import { readLocal, writeLocal } from '../../../../../agent-chat/src/utils/localStore';
import { useCallback, useLayoutEffect, useMemo, useState, useRef } from 'react';
import { type ComposerMode } from '../../../../../agent-chat/src/components/menus/ComposerPlusMenu';
import { segmentsContentKey, type ComposerSegment } from '../../../../../agent-chat/src/utils/composerSegments';
import { streamingStore } from '../../../../../agent-chat/src/utils/streamingStore';
import { composerSegmentsActions } from '../../../../../agent-chat/src/utils/composerStore';

const COMPOSER_MODE_KEY_PREFIX = 'yuna:composer-mode-v1:';

/** 尚无会话（空态输入框）对应的草稿槽键 */
const NO_THREAD_DRAFT_KEY = '';

// info 合法的 Composer 模式取值
const COMPOSER_MODE_VALUES: ComposerMode[] = ['agent', 'plan', 'team', 'debug', 'ask'];

// info 会话级模式的本地键（按槽隔离：threadId 或空态槽）
function composerModeKeyForSlot(slot: string): string {
	return `${COMPOSER_MODE_KEY_PREFIX}${slot}`;
}

// info 读取某会话槽的模式（无值/非法回落 agent）
function readComposerModeBySlot(slot: string): ComposerMode {
	try {
		if (typeof window === 'undefined') return 'agent';
		const v = readLocal(composerModeKeyForSlot(slot));
		if (v && (COMPOSER_MODE_VALUES as string[]).includes(v)) return v as ComposerMode;
	} catch {
		/* ignore */
	}
	return 'agent';
}

// info 写入某会话槽的模式
function writeComposerModeBySlot(slot: string, m: ComposerMode): void {
	try {
		writeLocal(composerModeKeyForSlot(slot), m);
	} catch {
		/* ignore */
	}
}

// info 该会话是否已有模式记录（供进会话默认模式判定：绑定会话无记录时默认 plan）
export function hasStoredComposerMode(threadId: string | null): boolean {
	try {
		return Boolean(readLocal(composerModeKeyForSlot(threadId ?? NO_THREAD_DRAFT_KEY)));
	} catch {
		return false;
	}
}

/**
 * 管理 Composer 域状态：输入片段、模式、附件错误、流式预览、live blocks、工具/错误对话框。
 * 传入 threadId 时额外按会话归档输入草稿：切换会话保留内容，切回时回显。
 */
export function useComposer(threadId: string | null = null) {
	/**
	 * 输入片段迁到模块级外部 store：根组件不再因打字重渲染，
	 * 只有输入区与派生展示（发送键/计量环）通过订阅跟随。
	 */
	const getComposerSegments = composerSegmentsActions.getMain;
	const setComposerSegments = composerSegmentsActions.setMain;
	const getInlineResendSegments = composerSegmentsActions.getInline;
	const setInlineResendSegments = composerSegmentsActions.setInline;

	/** 按会话归档的输入草稿（仅内存；键为会话 id，空态用 NO_THREAD_DRAFT_KEY） */
	const composerDraftsRef = useRef<Map<string, ComposerSegment[]>>(new Map());
	/** 当前草稿槽对应的键（undefined 表示尚未登记，用于跳过首次挂载） */
	const composerDraftSlotRef = useRef<string | undefined>(undefined);

	/** 会话级 Composer 模式（T43：按线程归档/回显；无值回落 agent） */
	const [composerMode, setComposerMode] = useState<ComposerMode>(() =>
		readComposerModeBySlot(threadId ?? NO_THREAD_DRAFT_KEY)
	);
	/** 模式的渲染期镜像：切换会话时读取「离开会话」的模式 */
	const composerModeRef = useRef<ComposerMode>(composerMode);
	composerModeRef.current = composerMode;
	/** 用户切换模式：写入当前会话槽（会话切换的归档由下方 layout effect 处理） */
	const setComposerModePersist = useCallback(
		(m: ComposerMode) => {
			const slot = composerDraftSlotRef.current ?? threadId ?? NO_THREAD_DRAFT_KEY;
			writeComposerModeBySlot(slot, m);
			setComposerMode(m);
		},
		[threadId]
	);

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
			composerDraftsRef.current.set(prevSlot, composerSegmentsActions.getMain());
			// info 离开会话：模式归档到旧槽
			writeComposerModeBySlot(prevSlot, composerModeRef.current);
		}
		composerDraftSlotRef.current = nextSlot;
		// info 进入会话：回显该会话模式（无值回落 agent）
		const nextMode = readComposerModeBySlot(nextSlot);
		if (nextMode !== composerModeRef.current) {
			setComposerMode(nextMode);
		}
		const draft = composerDraftsRef.current.get(nextSlot) ?? [];
		if (segmentsContentKey(draft) !== segmentsContentKey(composerSegmentsActions.getMain())) {
			// info 焦点仍在输入框时，ComposerRichInput 的聚焦白名单会拦截这次“外部替换”写回，
			// info 导致 DOM 停留旧会话文本；会话切换先移出焦点，保证目标草稿可靠回显。
			const active =
				typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
			if (active?.closest?.('.ref-composer-rich-input')) {
				active.blur();
			}
			setComposerSegments(draft);
		}
	}, [threadId, setComposerSegments]);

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
		/** 可读动作摘要（能力工具等无命令/路径形态的工具在审批卡展示） */
		detail?: string;
		/** 子任务审批标识（存在时弹窗标注「来自子任务」） */
		agentId?: string;
	} | null>(null);

	/** cfg:// 设置写审批请求（三态卡片数据源） */
	const [cfgApprovalRequest, setCfgApprovalRequest] = useState<{
		approvalId: string;
		path: string;
		previous: string;
		value: string;
		save: boolean;
		shadowedBy?: string;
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
			composerDraftsRef.current.set(slot, composerSegmentsActions.getMain());
		}
		// info 工作区切换必然把当前会话重置为空态，草稿槽同步切到空态槽，避免被后续切换 effect 覆盖
		composerDraftSlotRef.current = NO_THREAD_DRAFT_KEY;
		composerSegmentsActions.resetAll();
		streamingStore.setStreamingThinking('');
		clearStreamingToolPreviewNow();
		resetLiveAgentBlocks();
		setToolApprovalRequest(null);
		setCfgApprovalRequest(null);
		setMistakeLimitRequest(null);
		setFirstChunkGateRequest(null);
	}, [clearStreamingToolPreviewNow, resetLiveAgentBlocks]);

	return {
		/** 读取主输入框片段（事件回调用，不参与根组件渲染） */
		getComposerSegments,
		setComposerSegments,
		/** 读取内联重发片段 */
		getInlineResendSegments,
		setInlineResendSegments,
		composerMode,
		setComposerMode: setComposerModePersist,
		composerAttachErr,
		setComposerAttachErr,
		composerAttachErrTimerRef,
		setStreamingThinking,
		setStreamingToolPreview,
		streamingToolPreviewClearTimerRef,
		setLiveAssistantBlocks,
		toolApprovalRequest,
		setToolApprovalRequest,
		cfgApprovalRequest,
		setCfgApprovalRequest,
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

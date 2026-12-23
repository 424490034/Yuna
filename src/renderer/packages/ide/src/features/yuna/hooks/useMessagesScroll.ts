import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
	type MutableRefObject,
	type RefObject,
} from 'react';
import type { ChatMessage } from '../types/threadTypes';

export const MESSAGES_FOLLOW_BOTTOM_BUFFER_PX = 120;
/** 触发向上分页的顶部接近阈值（px） */
const MESSAGES_NEAR_TOP_THRESHOLD_PX = 80;
/** 向上分页触发冷却（毫秒，防滚动风暴） */
const MESSAGES_NEAR_TOP_COOLDOWN_MS = 800;
const MESSAGES_MIN_SCROLLABLE_OVERFLOW_PX = 120;
export const MESSAGES_SCROLL_TO_BOTTOM_BUTTON_DISTANCE_PX = 180;
const MESSAGES_THREAD_OPEN_SETTLE_DELAY_MS = 420;
const MESSAGES_THREAD_OPEN_SETTLE_MID_DELAY_MS = 180;

/** 塌缩后高度回升（如 Brief 卡延迟挂载）时恢复贴底意图的观察窗口 */
const SCROLL_SHRINK_RECOVERY_WINDOW_MS = 2000;
/** 塌缩钳制伪影保护窗口：窗口内停在原始 max 的滚动事件视为浏览器钳制，不改贴底意图 */
const SCROLL_SHRINK_ARTIFACT_WINDOW_MS = 500;
/** 平滑跳底期间目标重发阈值：目标偏移超过该值才重发平滑滚动（重发会取消进行中的动画） */
const SMOOTH_TARGET_RETUNE_PX = 6;

/** 可滚动视口的键盘滚动键：按下即视为用户接管（取消程序化贴底） */
const SCROLL_KEYDOWN_CODES = new Set([
	'ArrowUp',
	'ArrowDown',
	'PageUp',
	'PageDown',
	'Home',
	'End',
	' ',
]);

/** 内容塌缩恢复凭据：记录塌缩时刻与当时的贴底意图（塌缩本身不再触发任何滚动写） */
type ScrollShrinkRecovery = {
	/** 塌缩被观测到的时刻（performance.now） */
	at: number;
	/** 塌缩发生时是否处于贴底跟随意图 */
	pinned: boolean;
};

/** 平滑跳底进行态：由统一追底循环驱动，目标增长时重发平滑滚动并按收敛判定结束 */
type SmoothJumpState = {
	/** 最近一次下发的平滑目标 */
	lastTarget: number;
	/** 跳底发起时锁定的 preflight 保护选项 */
	protectActivePreflight: boolean;
	/** 已运行帧数 */
	frames: number;
	/** 距目标连续稳定帧数 */
	stableFrames: number;
	/** 上一帧距目标的距离 */
	lastDistance: number;
};

/** 平滑贴底收敛的最大帧数（约 1.5s，兜底裁剪/惰性布局持续增长） */
export const MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES = 90;

/** 平滑贴底收敛判定参数 */
export type ProgrammaticBottomConvergence = {
	/** 已运行帧数 */
	frames: number;
	/** 距目标连续稳定的帧数 */
	stableFrames: number;
	/** 当前距目标像素差 */
	distanceToTarget: number;
};

/**
 * 平滑贴底是否收敛：距离目标足够近且连续稳定三帧，或达到最大帧数兜底。
 * 裁剪/内容惰性布局下 scrollHeight 会继续增长，需在滚动帧重算目标而不是一次定位。
 */
export function shouldSettleProgrammaticBottomScroll(params: ProgrammaticBottomConvergence): boolean {
	if (params.frames >= MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES) {
		return true;
	}
	return Math.abs(params.distanceToTarget) <= 2 && params.stableFrames >= 3;
}

export type MessagesScrollMetrics = {
	maxScroll: number;
	clampedTop: number;
	distanceFromBottom: number;
	nearBottom: boolean;
	canJumpToBottom: boolean;
};

export type MessagesScrollSyncSource = 'user' | 'layout' | 'programmatic';
export type ScrollMessagesToBottomOptions = {
	protectActivePreflight?: boolean;
	/** 用户主动触发（如跳底按钮）：不受「会话自动滚动」开关限制 */
	manual?: boolean;
};

export type UseMessagesScrollParams = {
	hasConversation: boolean;
	currentId: string | null;
	currentIdRef: MutableRefObject<string | null>;
	messages: ChatMessage[];
	messagesThreadId: string | null;
	messagesThreadIdRef: MutableRefObject<string | null>;
	awaitingReply: boolean;
	/** 会话自动滚动开关（关闭后停止贴底跟随等一切自动滚动，用户手动跳底仍可用） */
	autoScrollEnabled?: boolean;
	/** 滚动接近顶部回调（分页翻页入口；缺省不启用）。触发后有冷却，避免风暴 */
	onNearTop?: () => void;
	/** 消息 track 的渲染键：composerMode 等导致 track 重挂载时用于重绑观察者 */
	trackKey?: string;
};

export type UseMessagesScrollResult = {
	messagesViewportRef: RefObject<HTMLDivElement | null>;
	messagesTrackRef: RefObject<HTMLDivElement | null>;
	pinMessagesToBottomRef: MutableRefObject<boolean>;
	showScrollToBottomButton: boolean;
	onMessagesScroll: () => void;
	scrollMessagesToBottom: (
		behavior?: ScrollBehavior,
		options?: ScrollMessagesToBottomOptions
	) => void;
	scheduleMessagesScrollToBottom: () => void;
	/** 外部直接写视口 scrollTop 前登记程序化守卫：避免该写入被误判为用户滚动 */
	registerProgrammaticBottomScrollWrite: () => void;
	syncMessagesScrollIndicators: () => void;
};

/** 计算滚动位置时，以「最后一条内容行（普通消息 / preflight / team 补充行）的底部」为准，
 *  而不是 track 的 scrollHeight 底部。这样 turn 容器 padding、tail spacer 等
 *  纯装饰性高度不会把视口顶下去；同时保留 messages viewport 自己的
 *  padding-bottom，让最后一条消息与底部输入区之间仍有安全呼吸感。 */
function resolveViewportBottomInset(viewport: HTMLElement): number {
	const view = viewport.ownerDocument?.defaultView;
	if (!view?.getComputedStyle) {
		return 0;
	}
	const styles = view.getComputedStyle(viewport);
	const paddingBottom = Number.parseFloat(styles.paddingBottom || '0') || 0;
	return Math.max(0, Math.min(paddingBottom, Math.max(0, viewport.clientHeight - 1)));
}

/** sticky user 底部与 preflight 顶端保留的视觉间距（px） */
const STICKY_USER_BOTTOM_GAP_PX = 16;

/**
 * 内容底几何：只在布局变化时测量一次后缓存。
 * 这里的结果与 scrollTop 无关（内部换算为内容坐标），滚动过程中可复用。
 */
export type MessagesContentBottomGeometry = {
	contentBottomScroll: number;
	activePreflightTopInTrack: number | null;
	stickyUserHeight: number;
};

/** 测量内容底几何：查询内容行并换算为内容坐标（布局变化时才需调用） */
export function measureContentBottomGeometry(
	viewport: HTMLElement,
	track: HTMLElement | null,
	bottomInset: number
): MessagesContentBottomGeometry {
	if (!track) {
		return {
			contentBottomScroll: Math.max(
				0,
				viewport.scrollHeight - viewport.clientHeight - bottomInset
			),
			activePreflightTopInTrack: null,
			stickyUserHeight: 0,
		};
	}
	const contentBottomRows = track.querySelectorAll<HTMLElement>(
		[
			'.ref-msg-row-measure[data-msg-index]',
			'.ref-msg-row-measure[data-preflight-for]',
			// info 尾部非消息内容（语音讨论 Brief 卡等）单独标记：纳入内容底，否则贴底目标偏低会与用户拖拽打架
			'[data-content-bottom]',
		].join(', ')
	);
	if (contentBottomRows.length === 0) {
		return {
			contentBottomScroll: Math.max(
				0,
				viewport.scrollHeight - viewport.clientHeight - bottomInset
			),
			activePreflightTopInTrack: null,
			stickyUserHeight: 0,
		};
	}
	const viewportRect = viewport.getBoundingClientRect();
	let maxBottomInViewport = -Infinity;
	let activePreflightTopInTrack: number | null = null;
	for (const row of Array.from(contentBottomRows)) {
		const rect = row.getBoundingClientRect();
		const bottomInViewport = rect.bottom - viewportRect.top;
		if (bottomInViewport > maxBottomInViewport) {
			maxBottomInViewport = bottomInViewport;
		}
		if (row.dataset?.preflightFor != null && rect.height > 0) {
			activePreflightTopInTrack = viewport.scrollTop + (rect.top - viewportRect.top);
		}
	}
	const stickyEl = viewport.querySelector?.('.ref-msg-sticky-user-wrap') as HTMLElement | null;
	const stickyUserHeight = stickyEl ? stickyEl.getBoundingClientRect().height : 0;
	if (!Number.isFinite(maxBottomInViewport)) {
		return {
			contentBottomScroll: Math.max(
				0,
				viewport.scrollHeight - viewport.clientHeight - bottomInset
			),
			activePreflightTopInTrack,
			stickyUserHeight,
		};
	}
	return {
		contentBottomScroll: Math.max(
			0,
			viewport.scrollTop + maxBottomInViewport - (viewport.clientHeight - bottomInset)
		),
		activePreflightTopInTrack,
		stickyUserHeight,
	};
}

/**
 * 由缓存的几何计算贴底目标：仅用 scrollTop 做 sticky preflight 保护夹取，无 DOM 读取。
 */
export function resolveContentBottomFromGeometry(
	viewport: Pick<HTMLElement, 'scrollTop'>,
	geometry: MessagesContentBottomGeometry,
	options: { protectActivePreflight?: boolean } = {}
): number {
	const { protectActivePreflight = true } = options;
	/* 贴底时不能让"活动 preflight 行"的顶被推到 sticky user 后面 —— 否则
	   header（"正在分析…"）会被钉在顶部的 user 气泡完全遮住。
	   计算允许的最大 scrollTop:让 preflight 顶端至少落在 sticky 下沿,并额外
	   预留 STICKY_USER_BOTTOM_GAP_PX 让 user 气泡视觉上不贴顶。 */
	if (
		protectActivePreflight &&
		geometry.activePreflightTopInTrack != null &&
		geometry.stickyUserHeight > 0
	) {
		const maxAllowedScroll = Math.max(
			0,
			geometry.activePreflightTopInTrack - geometry.stickyUserHeight - STICKY_USER_BOTTOM_GAP_PX
		);
		if (viewport.scrollTop > maxAllowedScroll + 1) {
			return geometry.contentBottomScroll;
		}
		return Math.max(0, Math.min(geometry.contentBottomScroll, maxAllowedScroll));
	}
	return geometry.contentBottomScroll;
}

/** 即时计算内容底目标（需重新测量；用于首次/无缓存场景） */
export function resolveContentBottomScroll(
	viewport: HTMLElement,
	track: HTMLElement | null,
	options: { protectActivePreflight?: boolean } = {}
): number {
	const bottomInset = resolveViewportBottomInset(viewport);
	const geometry = measureContentBottomGeometry(viewport, track, bottomInset);
	return resolveContentBottomFromGeometry(viewport, geometry, options);
}

export function measureMessagesScroll(
	viewport: Pick<HTMLElement, 'scrollHeight' | 'clientHeight' | 'scrollTop'>
): MessagesScrollMetrics {
	const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight);
	const clampedTop = Math.max(0, Math.min(viewport.scrollTop, maxScroll));
	const distanceFromBottom = Math.max(0, maxScroll - clampedTop);
	return {
		maxScroll,
		clampedTop,
		distanceFromBottom,
		nearBottom: distanceFromBottom < MESSAGES_FOLLOW_BOTTOM_BUFFER_PX,
		canJumpToBottom: maxScroll > MESSAGES_MIN_SCROLLABLE_OVERFLOW_PX,
	};
}

/**
 * “贴底跟随”表示用户是否仍希望继续跟随最新消息，而不是当前几何上是否正好在底部。
 *
 * 只有用户滚动可以重新建立贴底意图；布局增长 / team 卡片插入 / 视口缩放等异步变化
 * 只保持当前意图，不能在用户主动上滚后把贴底 intent 重新拉回。
 */
export function derivePinnedBottomIntent(
	previousPinned: boolean,
	metrics: Pick<MessagesScrollMetrics, 'nearBottom'>,
	source: MessagesScrollSyncSource
): boolean {
	if (source === 'user') {
		return metrics.nearBottom;
	}
	return previousPinned;
}

/**
 * 用户拖到实际滚动底部后，记录“保持实际底部”意图：
 * 尾部存在 spacer/Brief 等内容时，内容底会高于实际底；若上方图表随后变高，
 * 仅按内容底计算目标会落在当前 scrollTop 之前，追底循环不再写入，视口便停在历史位置。
 * 该意图让追底目标至少取实际可滚动底部，只向下补，不向上拉。
 */
export function deriveKeepActualBottomIntent(
	previous: boolean,
	metrics: { atActualBottom: boolean },
	source: MessagesScrollSyncSource
): boolean {
	if (source === 'user') {
		return metrics.atActualBottom;
	}
	if (source === 'programmatic' && metrics.atActualBottom) {
		return true;
	}
	return previous;
}

/** 解析追底目标：实际底部意图生效时，不得低于 viewport 的真实可滚动底部 */
export function resolveScrollFollowTarget(params: {
	contentBottomScroll: number;
	viewportScrollHeight: number;
	viewportClientHeight: number;
	keepActualBottom: boolean;
}): number {
	if (!params.keepActualBottom) {
		return params.contentBottomScroll;
	}
	const actualBottom = Math.max(0, params.viewportScrollHeight - params.viewportClientHeight);
	return Math.max(params.contentBottomScroll, actualBottom);
}

export function deriveShowScrollToBottomButton(params: {
	metrics: Pick<MessagesScrollMetrics, 'canJumpToBottom' | 'distanceFromBottom'>;
	pinnedBottomIntent: boolean;
	suppress: boolean;
}): boolean {
	const { metrics, pinnedBottomIntent, suppress } = params;
	if (suppress || pinnedBottomIntent) {
		return false;
	}
	return (
		metrics.canJumpToBottom &&
		metrics.distanceFromBottom > MESSAGES_SCROLL_TO_BOTTOM_BUTTON_DISTANCE_PX
	);
}

/**
 * 对话消息滚动控制：粘底跟随、滚动指示器、跳转按钮、会话切换后的贴底恢复。
 *
 * 当前实现遵循主流聊天列表的“follow output”思路：
 *  - `pinMessagesToBottomRef` 表示“是否继续跟随底部”的用户意图
 *  - 实际距离 / 是否接近底部是另一套几何状态
 *  - 内容高度变化只触发补滚，不会把贴底意图意外打掉
 */
export function useMessagesScroll(params: UseMessagesScrollParams): UseMessagesScrollResult {
	const {
		hasConversation,
		currentId,
		currentIdRef,
		messages,
		messagesThreadId,
		messagesThreadIdRef,
	awaitingReply,
	autoScrollEnabled = true,
	trackKey,
	onNearTop,
} = params;

	const messagesViewportRef = useRef<HTMLDivElement>(null);
	const messagesTrackRef = useRef<HTMLDivElement>(null);
	const pendingMessagesScrollRestoreRef = useRef<string | null>(null);
	const pinMessagesToBottomRef = useRef(true);
	const [showScrollToBottomButton, setShowScrollToBottomButton] = useState(false);
	const suppressScrollToBottomButtonRef = useRef(false);
	const suppressScrollToBottomButtonTimerRef = useRef<number | null>(null);
	/** 统一追底循环帧句柄：唯一 rAF 驱动，事件触发（RO/滚动/布局通知）逐次踢跑 */
	const followLoopRafRef = useRef<number | null>(null);
	/** 平滑跳底进行态：与追底循环共用一帧驱动 */
	const smoothJumpRef = useRef<SmoothJumpState | null>(null);
	/** 跟随模式续帧收敛状态：连续无改善或总帧数超限即停帧，防止目标不可达时 rAF 空转 */
	const followConvergeRef = useRef<{
		frames: number;
		stableFrames: number;
		lastDistance: number;
	} | null>(null);
	const programmaticBottomScrollRef = useRef(false);
	const programmaticBottomScrollTimerRef = useRef<number | null>(null);
	const messagesTrackScrollHeightRef = useRef(0);
	const messagesViewportClientHeightRef = useRef(0);
	/** 上一次观测到的 scrollTop：用于识别用户主动上滚并立即停止贴底跟随 */
	const lastObservedScrollTopRef = useRef(0);
	/** 用户是否已拖到实际滚动底部：图表等异步变高时按实际底部继续跟随 */
	const keepActualBottomRef = useRef(false);
	/** 视口 scrollHeight 跟踪（ResizeObserver 内更新，用于内容塌缩检测） */
	const messagesViewportScrollHeightRef = useRef(0);
	/** 最近一次内容塌缩记录：null 表示无未决塌缩 */
	const scrollShrinkRecoveryRef = useRef<ScrollShrinkRecovery | null>(null);
	/** 最近一次用户真实输入时刻（wheel/touch/pointer），塌缩恢复期间有输入则不自动拉底 */
	const lastUserInputAtRef = useRef(0);
	/** 内容底几何缓存：布局签名不变时复用，滚动过程不再 querySelectorAll/测 rect */
	const contentBottomGeometryCacheRef = useRef<{
		key: string;
		geometry: MessagesContentBottomGeometry;
	} | null>(null);
	const prevMessagesLenForScrollRef = useRef(0);
	const prevLastUserMessageForScrollRef = useRef<ChatMessage | null>(null);
	const awaitingReplyRef = useRef(awaitingReply);
	awaitingReplyRef.current = awaitingReply;
	/** 会话自动滚动开关（ref 供事件回调读取最新值，避免闭包过期） */
	const autoScrollEnabledRef = useRef(autoScrollEnabled);
	autoScrollEnabledRef.current = autoScrollEnabled;
	/** 顶部翻页回调（ref 镜像：滚动处理器读最新值，不随入参重建） */
	const onNearTopRef = useRef(onNearTop);
	onNearTopRef.current = onNearTop;
	/** 上次顶部翻页触发时刻（冷却窗口基准） */
	const lastNearTopFiredAtRef = useRef(0);

	const clearScrollToBottomButtonSuppression = useCallback(() => {
		suppressScrollToBottomButtonRef.current = false;
		if (suppressScrollToBottomButtonTimerRef.current !== null) {
			window.clearTimeout(suppressScrollToBottomButtonTimerRef.current);
			suppressScrollToBottomButtonTimerRef.current = null;
		}
	}, []);

	const clearProgrammaticBottomScrollGuard = useCallback(() => {
		programmaticBottomScrollRef.current = false;
		if (programmaticBottomScrollTimerRef.current !== null) {
			window.clearTimeout(programmaticBottomScrollTimerRef.current);
			programmaticBottomScrollTimerRef.current = null;
		}
		// info 用户滚动/切线程时同时取消平滑跳底进行态（追底循环由滚动事件重新决定意图）
		smoothJumpRef.current = null;
	}, []);

	const startProgrammaticBottomScrollGuard = useCallback(
		(behavior: ScrollBehavior = 'auto') => {
			programmaticBottomScrollRef.current = true;
			if (programmaticBottomScrollTimerRef.current !== null) {
				window.clearTimeout(programmaticBottomScrollTimerRef.current);
			}
			programmaticBottomScrollTimerRef.current = window.setTimeout(
				() => {
					programmaticBottomScrollRef.current = false;
					programmaticBottomScrollTimerRef.current = null;
				},
				behavior === 'smooth' ? 1600 : 120
			);
		},
		[]
	);

	/** 读取内容底几何：布局签名不变时直接复用缓存，避免滚动路径强制同步布局 */
	const getContentBottomGeometry = useCallback(
		(
			viewport: HTMLElement,
			track: HTMLElement | null
		): MessagesContentBottomGeometry => {
			const key = `${viewport.scrollHeight}:${viewport.clientHeight}:${track?.scrollHeight ?? 0}:${track?.childElementCount ?? 0}`;
			const cached = contentBottomGeometryCacheRef.current;
			if (cached && cached.key === key) {
				return cached.geometry;
			}
			const bottomInset = resolveViewportBottomInset(viewport);
			const geometry = measureContentBottomGeometry(viewport, track, bottomInset);
			contentBottomGeometryCacheRef.current = { key, geometry };
			return geometry;
		},
		[]
	);

	const syncMessagesScrollState = useCallback(
		(source: MessagesScrollSyncSource) => {
			const el = messagesViewportRef.current;
			if (!el) {
				return;
			}
			const previousScrollTop = lastObservedScrollTopRef.current;
			const rawMetrics = measureMessagesScroll(el);
			lastObservedScrollTopRef.current = rawMetrics.clampedTop;
			// 浏览器钳制伪影保护：内容塌缩（如回合结束补高移除、卡片收起）导致 scrollHeight
			// 缩水时，浏览器会把 scrollTop 钳到新 max 并派发 isTrusted 滚动事件。这不是用户
			// 滚动，不能据此把贴底意图打死——塌缩之后 Brief 卡等内容会把高度补回来，届时
			// 需要保持跟随。判定条件：存在未决塌缩记录 + 处于保护窗口 + 当前停在原始 max。
			const pendingRecovery = scrollShrinkRecoveryRef.current;
			const isClampArtifact =
				source === 'user' &&
				pendingRecovery != null &&
				performance.now() - pendingRecovery.at <= SCROLL_SHRINK_ARTIFACT_WINDOW_MS &&
				rawMetrics.clampedTop >= rawMetrics.maxScroll - 1;
			const effectiveSource =
				source === 'user' && programmaticBottomScrollRef.current
					? 'programmatic'
					: isClampArtifact
						? 'layout'
						: source;
			// info 用户主动上滚（含距底 120px 内的微调）立即退出贴底跟随，
			// 避免布局/流式更新把视口又拉回底部形成拉锯。
			const userScrolledUp =
				effectiveSource === 'user' && rawMetrics.clampedTop < previousScrollTop - 0.5;
			const track = messagesTrackRef.current;
			const contentMaxScroll = resolveContentBottomFromGeometry(
				el,
				getContentBottomGeometry(el, track),
				{ protectActivePreflight: awaitingReplyRef.current }
			);
			const metrics: MessagesScrollMetrics = {
				maxScroll: contentMaxScroll,
				clampedTop: rawMetrics.clampedTop,
				distanceFromBottom: Math.max(0, contentMaxScroll - rawMetrics.clampedTop),
				nearBottom:
					Math.max(0, contentMaxScroll - rawMetrics.clampedTop) <
					MESSAGES_FOLLOW_BOTTOM_BUFFER_PX,
				canJumpToBottom: contentMaxScroll > MESSAGES_MIN_SCROLLABLE_OVERFLOW_PX,
			};
			pinMessagesToBottomRef.current = derivePinnedBottomIntent(
				pinMessagesToBottomRef.current,
				metrics,
				effectiveSource
			);
			// info 自动滚动关闭时不做"意图保持"：贴底意图只取决于当前是否真的在底部，
			// 否则内容增长后跳底按钮会一直隐藏，用户失去手动回到最新消息的入口
			if (!autoScrollEnabledRef.current) {
				pinMessagesToBottomRef.current = metrics.nearBottom;
			}
			if (userScrolledUp) {
				pinMessagesToBottomRef.current = false;
			}
			keepActualBottomRef.current = deriveKeepActualBottomIntent(
				keepActualBottomRef.current,
				{ atActualBottom: rawMetrics.clampedTop >= rawMetrics.maxScroll - 1 },
				effectiveSource
			);
			if (suppressScrollToBottomButtonRef.current) {
				if (metrics.nearBottom || !metrics.canJumpToBottom) {
					clearScrollToBottomButtonSuppression();
				}
				setShowScrollToBottomButton(false);
				return;
			}
			const shouldShowJumpButton = deriveShowScrollToBottomButton({
				metrics,
				pinnedBottomIntent: pinMessagesToBottomRef.current,
				suppress: suppressScrollToBottomButtonRef.current,
			});
			setShowScrollToBottomButton((prev) =>
				prev === shouldShowJumpButton ? prev : shouldShowJumpButton
			);
		},
		[
			clearScrollToBottomButtonSuppression,
			getContentBottomGeometry,
			messagesTrackRef,
		]
	);

	const syncMessagesScrollIndicators = useCallback(() => {
		syncMessagesScrollState('layout');
	}, [syncMessagesScrollState]);

	const applyResolvedBottomScroll = useCallback(
		(
			behavior: ScrollBehavior = 'auto',
			options: ScrollMessagesToBottomOptions = {}
		) => {
			const el = messagesViewportRef.current;
			if (!el) {
				return false;
			}
			const track = messagesTrackRef.current;
			const targetScroll = resolveContentBottomFromGeometry(
				el,
				getContentBottomGeometry(el, track),
				{ protectActivePreflight: options.protectActivePreflight ?? awaitingReplyRef.current }
			);
			// info 防回拉保险：视口已在内容底之下（尾部存在 Brief 卡等非消息高度）时不再向上拉回，
			// 否则程序化贴底会与用户拖拽到底的操作反复打架，表现为拖到底就上跳、按住不停闪烁
			if (el.scrollTop > targetScroll) {
				syncMessagesScrollState('programmatic');
				return true;
			}
			if (behavior === 'auto') {
				el.scrollTop = targetScroll;
			} else {
				el.scrollTo({ top: targetScroll, behavior });
			}
			syncMessagesScrollState('programmatic');
			return true;
		},
		[getContentBottomGeometry, syncMessagesScrollState]
	);

	/**
	 * 统一追底单帧：全链路唯一允许写 scrollTop 的收敛点。
	 *  - 跟随模式：内容底增长时向下补齐，绝不向上写（塌缩交给浏览器钳制，不与之对撞）
	 *  - 平滑跳底模式：目标偏移超阈值才重发平滑滚动，按收敛判定结束
	 * 循环为事件驱动：RO/滚动/布局通知踢跑一帧，贴稳即停，不常驻 rAF。
	 */
	const followStep = useCallback(() => {
		followLoopRafRef.current = null;
		const el = messagesViewportRef.current;
		if (!el) {
			return;
		}
		const smooth = smoothJumpRef.current;
		// info 自动滚动关闭时停止跟随写帧（平滑跳底由用户手动触发，仍可继续收敛）
		if (!smooth && (!autoScrollEnabledRef.current || !pinMessagesToBottomRef.current)) {
			return;
		}
		const contentTarget = resolveContentBottomFromGeometry(
			el,
			getContentBottomGeometry(el, messagesTrackRef.current),
			{
				protectActivePreflight: smooth
					? smooth.protectActivePreflight
					: awaitingReplyRef.current,
			}
		);
		const target = resolveScrollFollowTarget({
			contentBottomScroll: contentTarget,
			viewportScrollHeight: el.scrollHeight,
			viewportClientHeight: el.clientHeight,
			keepActualBottom: !smooth && keepActualBottomRef.current,
		});
		if (smooth) {
			smooth.frames += 1;
			const distance = target - el.scrollTop;
			// info 距离稳定帧统计：连续贴近目标若干帧后结束平滑跳底
			smooth.stableFrames =
				Math.abs(distance - smooth.lastDistance) <= 0.5 ? smooth.stableFrames + 1 : 0;
			smooth.lastDistance = distance;
			// info 目标偏移超阈值才重发平滑滚动：每帧重发会不断取消进行中的动画导致卡顿。
			// 中途内容塌缩使目标小于当前位置时同样重发——这是收敛到真实内容底（合法的向上收敛），
			// 与跟随模式"绝不向上写"不冲突，因为此刻不存在与用户意图对撞的竞争写入方。
			if (Math.abs(target - smooth.lastTarget) > SMOOTH_TARGET_RETUNE_PX) {
				smooth.lastTarget = target;
				// info 重发会取消进行中的动画：同步延长程序化守卫窗口，避免守卫过期后
				// 动画残余滚动事件被打成用户意图，把跳底中的 pinned 意图打死
				startProgrammaticBottomScrollGuard('smooth');
				el.scrollTo({ top: target, behavior: 'smooth' });
			}
			if (
				shouldSettleProgrammaticBottomScroll({
					frames: smooth.frames,
					stableFrames: smooth.stableFrames,
					distanceToTarget: Math.abs(distance),
				})
			) {
				smoothJumpRef.current = null;
				syncMessagesScrollState('programmatic');
				return;
			}
			followLoopRafRef.current = requestAnimationFrame(followStep);
			return;
		}
		// info 跟随模式：只向下追内容底增长；写入会触发滚动事件，由守卫归因为程序化
		const distance = target - el.scrollTop;
		if (distance > 1) {
			// info 程序化写入登记守卫：写入产生的滚动事件若被打成用户意图，
			// 会在几何刷新期间误判为用户上滚打死 pinned，追底随即中断
			startProgrammaticBottomScrollGuard('auto');
			el.scrollTop = target;
			// info 续帧收敛兜底：距目标连续无改善或总帧数达到上限即停帧，
			// 目标不可达（内容持续增长超出视口能力）时不无限 rAF 空转；
			// 后续布局/滚动事件会重新踢跑新一轮追底，跟随能力不受影响
			const converge =
				followConvergeRef.current ?? {
					frames: 0,
					stableFrames: 0,
					lastDistance: Number.POSITIVE_INFINITY,
				};
			converge.frames += 1;
			converge.stableFrames =
				converge.lastDistance - distance > 0.5 ? 0 : converge.stableFrames + 1;
			converge.lastDistance = distance;
			followConvergeRef.current = converge;
			if (
				!shouldSettleProgrammaticBottomScroll({
					frames: converge.frames,
					stableFrames: converge.stableFrames,
					distanceToTarget: distance,
				})
			) {
				followLoopRafRef.current = requestAnimationFrame(followStep);
				return;
			}
			// info 命中收敛兜底：停帧并按程序化来源同步一次状态
			followConvergeRef.current = null;
			syncMessagesScrollState('programmatic');
			return;
		}
		followConvergeRef.current = null;
		syncMessagesScrollState('programmatic');
	}, [
		getContentBottomGeometry,
		messagesTrackRef,
		startProgrammaticBottomScrollGuard,
		syncMessagesScrollState,
	]);

	/** 踢一脚追底循环：pinned 或平滑跳底进行中才实际起帧；已有帧则合并 */
	const scheduleFollow = useCallback(() => {
		if (followLoopRafRef.current !== null) {
			return;
		}
		// info 自动滚动关闭且无用户手动平滑跳底时不起帧
		if (!autoScrollEnabledRef.current && smoothJumpRef.current == null) {
			return;
		}
		if (!pinMessagesToBottomRef.current && smoothJumpRef.current == null) {
			return;
		}
		// info 新一轮追底起帧：重置跟随模式收敛计数
		followConvergeRef.current = null;
		followLoopRafRef.current = requestAnimationFrame(followStep);
	}, [followStep]);

	const onMessagesScroll = useCallback(() => {
		syncMessagesScrollState('user');
		// info 接近顶部触发分页翻页（有冷却窗口，防风暴）；仅用户滚动来源触发
		if (onNearTopRef.current) {
			const viewport = messagesViewportRef.current;
			if (viewport && viewport.scrollTop <= MESSAGES_NEAR_TOP_THRESHOLD_PX) {
				const now = Date.now();
				if (now - lastNearTopFiredAtRef.current >= MESSAGES_NEAR_TOP_COOLDOWN_MS) {
					lastNearTopFiredAtRef.current = now;
					onNearTopRef.current();
				}
			}
		}
		// info 用户滚动后若保持贴底意图：立即踢统一循环追向内容底（循环按距离判定，贴稳不写）
		if (pinMessagesToBottomRef.current) {
			scheduleFollow();
		}
	}, [syncMessagesScrollState, scheduleFollow]);

	const scrollMessagesToBottom = useCallback(
		(
			behavior: ScrollBehavior = 'auto',
			options: ScrollMessagesToBottomOptions = {}
		) => {
			const el = messagesViewportRef.current;
			if (!el) {
				return;
			}
			// info 自动滚动关闭时忽略非手动触发的贴底（手动跳底按钮不受限）
			if (!autoScrollEnabledRef.current && !options.manual) {
				return;
			}
			pinMessagesToBottomRef.current = true;
			startProgrammaticBottomScrollGuard(behavior);
			if (behavior === 'smooth') {
				suppressScrollToBottomButtonRef.current = true;
				if (suppressScrollToBottomButtonTimerRef.current !== null) {
					window.clearTimeout(suppressScrollToBottomButtonTimerRef.current);
				}
				suppressScrollToBottomButtonTimerRef.current = window.setTimeout(() => {
					clearScrollToBottomButtonSuppression();
					syncMessagesScrollState('layout');
				}, 1400);
				setShowScrollToBottomButton(false);
				// info 平滑跳底：初始目标交给平滑滚动，进行态交给统一追底循环（目标增长重发、收敛即停）
				const protectActivePreflight = options.protectActivePreflight ?? awaitingReplyRef.current;
				const initialTarget = resolveContentBottomFromGeometry(
					el,
					getContentBottomGeometry(el, messagesTrackRef.current),
					{ protectActivePreflight }
				);
				smoothJumpRef.current = {
					lastTarget: initialTarget,
					protectActivePreflight,
					frames: 0,
					stableFrames: 0,
					lastDistance: Number.POSITIVE_INFINITY,
				};
				el.scrollTo({ top: initialTarget, behavior: 'smooth' });
				scheduleFollow();
				return;
			}
			clearScrollToBottomButtonSuppression();
			setShowScrollToBottomButton(false);
			// info 立即定位与新平滑跳底互斥：清除残留的平滑跳底进行态，避免双写入方对撞
			smoothJumpRef.current = null;
			applyResolvedBottomScroll(behavior, options);
			// info 立即定位后循环待命：惰性布局再增长时由事件踢跑继续向下追
			scheduleFollow();
		},
		[
			applyResolvedBottomScroll,
			clearScrollToBottomButtonSuppression,
			startProgrammaticBottomScrollGuard,
			scheduleFollow,
			syncMessagesScrollState,
			getContentBottomGeometry,
			awaitingReplyRef,
		]
	);

	const scheduleMessagesScrollToBottom = useCallback(() => {
		scheduleFollow();
	}, [scheduleFollow]);

	/** 外部直接写 scrollTop 前登记程序化守卫：与追底循环写入同一保护语义 */
	const registerProgrammaticBottomScrollWrite = useCallback(() => {
		startProgrammaticBottomScrollGuard('auto');
	}, [startProgrammaticBottomScrollGuard]);

	useLayoutEffect(() => {
		pendingMessagesScrollRestoreRef.current = currentId;
		pinMessagesToBottomRef.current = true;
		clearScrollToBottomButtonSuppression();
		clearProgrammaticBottomScrollGuard();
		setShowScrollToBottomButton(false);
		messagesTrackScrollHeightRef.current = 0;
		messagesViewportClientHeightRef.current = 0;
		messagesViewportScrollHeightRef.current = 0;
		lastObservedScrollTopRef.current = 0;
		keepActualBottomRef.current = false;
		scrollShrinkRecoveryRef.current = null;
		// info 切换会话：清空内容底几何缓存，下一帧按新布局重测
		contentBottomGeometryCacheRef.current = null;
		if (followLoopRafRef.current !== null) {
			cancelAnimationFrame(followLoopRafRef.current);
			followLoopRafRef.current = null;
		}
		followConvergeRef.current = null;
		smoothJumpRef.current = null;
	}, [currentId, clearScrollToBottomButtonSuppression, clearProgrammaticBottomScrollGuard]);

	useLayoutEffect(() => {
		if (!hasConversation || !currentId || messagesThreadId !== currentId) {
			return;
		}
		if (pendingMessagesScrollRestoreRef.current !== currentId) {
			return;
		}
		let rafId1 = 0;
		let rafId2 = 0;
		let rafId3 = 0;
		let timeoutId1 = 0;
		let timeoutId2 = 0;
		const restoreBottom = (clearPending = false) => {
			if (
				pendingMessagesScrollRestoreRef.current !== currentId &&
				currentIdRef.current !== currentId
			) {
				return false;
			}
			if (
				currentIdRef.current !== currentId ||
				messagesThreadIdRef.current !== currentId
			) {
				return false;
			}
			// info 自动滚动关闭时不做会话切换贴底（保留用户手动滚动位置）
			if (!autoScrollEnabledRef.current) {
				if (clearPending) {
					pendingMessagesScrollRestoreRef.current = null;
				}
				return false;
			}
			keepActualBottomRef.current = false;
			pinMessagesToBottomRef.current = true;
			// info 恢复贴底同样属于程序化写入：先登记守卫，避免异步 scroll 事件被误判为用户滚动
			startProgrammaticBottomScrollGuard('auto');
			const didScroll = applyResolvedBottomScroll('auto');
			if (didScroll && clearPending) {
				pendingMessagesScrollRestoreRef.current = null;
			}
			return didScroll;
		};
		rafId1 = requestAnimationFrame(() => {
			if (!restoreBottom(true)) {
				return;
			}
			rafId2 = requestAnimationFrame(() => {
				if (!pinMessagesToBottomRef.current) {
					return;
				}
				if (!restoreBottom()) {
					return;
				}
				rafId3 = requestAnimationFrame(() => {
					if (!pinMessagesToBottomRef.current) {
						return;
					}
					restoreBottom();
				});
			});
		});
		timeoutId1 = window.setTimeout(() => {
			if (!pinMessagesToBottomRef.current) {
				return;
			}
			restoreBottom();
		}, MESSAGES_THREAD_OPEN_SETTLE_MID_DELAY_MS);
		timeoutId2 = window.setTimeout(() => {
			if (!pinMessagesToBottomRef.current) {
				return;
			}
			restoreBottom();
		}, MESSAGES_THREAD_OPEN_SETTLE_DELAY_MS);
		return () => {
			cancelAnimationFrame(rafId1);
			cancelAnimationFrame(rafId2);
			cancelAnimationFrame(rafId3);
			window.clearTimeout(timeoutId1);
			window.clearTimeout(timeoutId2);
		};
	}, [
		hasConversation,
		currentId,
		currentIdRef,
		messages.length,
		messagesThreadId,
		messagesThreadIdRef,
		applyResolvedBottomScroll,
		startProgrammaticBottomScrollGuard,
	]);

	/**
	 * track 重挂载（composerMode 变化等）后重新接管布局：
	 * 清空旧几何缓存，并在自动滚动开启且仍处于贴底意图时补一次滚底。
	 */
	useLayoutEffect(() => {
		contentBottomGeometryCacheRef.current = null;
		messagesTrackScrollHeightRef.current = 0;
		messagesViewportScrollHeightRef.current = 0;
		lastObservedScrollTopRef.current = 0;
		keepActualBottomRef.current = false;
		if (!hasConversation || !autoScrollEnabledRef.current || !pinMessagesToBottomRef.current) {
			return;
		}
		scheduleMessagesScrollToBottom();
		const rafId = requestAnimationFrame(() => {
			scheduleMessagesScrollToBottom();
		});
		return () => cancelAnimationFrame(rafId);
	}, [trackKey, hasConversation, scheduleMessagesScrollToBottom]);

	useLayoutEffect(() => {
		const len = messages.length;
		const prev = prevMessagesLenForScrollRef.current;
		const lastMessage = messages[len - 1] ?? null;
		const prevLastUserMessage = prevLastUserMessageForScrollRef.current;
		prevMessagesLenForScrollRef.current = len;
		prevLastUserMessageForScrollRef.current =
			lastMessage?.role === 'user' ? lastMessage : null;
		if (
			currentId != null &&
			messagesThreadId === currentId &&
			lastMessage?.role === 'user' &&
			(len > prev || lastMessage !== prevLastUserMessage)
		) {
			// info 自动滚动关闭时：不把气泡顶到视口顶部，也不启动追底
			if (!autoScrollEnabledRef.current) {
				return;
			}
			pinMessagesToBottomRef.current = true;
			/**
			 * 「发送 / 重发后把气泡顶到视口顶部」依赖 AgentChatPanel 的 activeTurnSpacerPx：
			 * 该 spacer 在另一个 useLayoutEffect 里通过 setState 计算，会触发 React 在
			 * paint 之前的同步重渲。如果这里立即 scrollTo(maxScroll)，使用的还是「没有
			 * spacer 时」的 scrollHeight，导致用户气泡先停在视口中部/底部、流式回复一冒
			 * 出来就和气泡叠在同一行；气泡背景不透明（var(--void-bg-3)）+ z-index:8 会
			 * 把回复的顶部完全盖住。
			 *
			 * 改为先调用 scheduleMessagesScrollToBottom（rAF 内读取最新 scrollHeight），
			 * 再追加一帧补滚，覆盖 spacer 因 ResizeObserver/补测量而再度变化的情形。
			 *
			 * inline resend 可能会把历史列表截短再替换成新的 user 消息，长度不一定增加；
			 * 因此这里用最后一条 user 消息对象是否变化来捕获“重新发送同一条气泡”的场景。
			 */
			scrollMessagesToBottom('auto');
			scheduleMessagesScrollToBottom();
			window.requestAnimationFrame(() => {
				scheduleMessagesScrollToBottom();
			});
		}
	}, [messages, currentId, messagesThreadId, scrollMessagesToBottom, scheduleMessagesScrollToBottom]);

	useLayoutEffect(() => {
		if (!hasConversation || !pinMessagesToBottomRef.current) {
			return;
		}
		scheduleMessagesScrollToBottom();
	}, [hasConversation, messages.length, currentId, messagesThreadId, scheduleMessagesScrollToBottom]);

	useLayoutEffect(() => {
		if (!hasConversation) {
			setShowScrollToBottomButton(false);
			return;
		}
		const rafId = requestAnimationFrame(() => {
			syncMessagesScrollState('layout');
		});
		return () => cancelAnimationFrame(rafId);
	}, [hasConversation, messages.length, currentId, messagesThreadId, syncMessagesScrollState]);

	/**
	 * 会话自动滚动开关切换：关闭时立即停帧并放弃贴底意图（保留当前阅读位置），
	 * 重新开启时恢复贴底意图并补齐到内容底。
	 */
	useLayoutEffect(() => {
		if (!autoScrollEnabled) {
			if (followLoopRafRef.current !== null) {
				cancelAnimationFrame(followLoopRafRef.current);
				followLoopRafRef.current = null;
			}
			followConvergeRef.current = null;
			smoothJumpRef.current = null;
			const el = messagesViewportRef.current;
			if (el) {
				// info 浏览器侧进行中的平滑动画不会因取消 rAF 而停止：以 auto 重设当前位置立即中断动画
				el.scrollTo({ top: el.scrollTop, behavior: 'auto' });
				syncMessagesScrollState('layout');
			}
			return;
		}
		if (!hasConversation) {
			return;
		}
		pinMessagesToBottomRef.current = true;
		scheduleMessagesScrollToBottom();
	}, [
		autoScrollEnabled,
		hasConversation,
		scheduleMessagesScrollToBottom,
		syncMessagesScrollState,
	]);

	useEffect(() => {
		if (!hasConversation) {
			return;
		}
		const outer = messagesViewportRef.current;
		const track = messagesTrackRef.current;
		if (!outer || !track) {
			return;
		}
		messagesTrackScrollHeightRef.current = track.scrollHeight;
		messagesViewportClientHeightRef.current = outer.clientHeight;
		messagesViewportScrollHeightRef.current = outer.scrollHeight;
		if (pinMessagesToBottomRef.current) {
			scheduleMessagesScrollToBottom();
		}
		syncMessagesScrollState('layout');
		const ro = new ResizeObserver(() => {
			const nextTrackHeight = track.scrollHeight;
			const nextViewportHeight = outer.clientHeight;
			const nextViewportScrollHeight = outer.scrollHeight;
			const prevViewportScrollHeight = messagesViewportScrollHeightRef.current;
			const trackChanged =
				Math.abs(nextTrackHeight - messagesTrackScrollHeightRef.current) > 1;
			const viewportChanged =
				Math.abs(nextViewportHeight - messagesViewportClientHeightRef.current) > 1;
			const scrollDelta = nextViewportScrollHeight - prevViewportScrollHeight;
			messagesTrackScrollHeightRef.current = nextTrackHeight;
			messagesViewportClientHeightRef.current = nextViewportHeight;
			messagesViewportScrollHeightRef.current = nextViewportScrollHeight;
			if (scrollDelta <= -1) {
				// 内容塌缩：只记录凭据，不触发任何滚动写（塌缩由浏览器钳制，不与之对撞）。
				// 之后 Brief 卡等延迟挂载会把高度补回来，届时恢复贴底意图由追底循环自然补齐。
				scrollShrinkRecoveryRef.current = {
					at: performance.now(),
					pinned: pinMessagesToBottomRef.current,
				};
			} else if (scrollDelta >= 1 && scrollShrinkRecoveryRef.current != null) {
				const recovery = scrollShrinkRecoveryRef.current;
				scrollShrinkRecoveryRef.current = null;
				const now = performance.now();
				if (
					recovery.pinned &&
					now - recovery.at <= SCROLL_SHRINK_RECOVERY_WINDOW_MS &&
					lastUserInputAtRef.current < recovery.at
				) {
					// info 塌缩后高度回升且期间无用户真实输入：恢复贴底意图，交给追底循环向下补齐
					pinMessagesToBottomRef.current = true;
					scheduleFollow();
				}
			}
			if ((trackChanged || viewportChanged) && pinMessagesToBottomRef.current) {
				scheduleMessagesScrollToBottom();
			}
			syncMessagesScrollState('layout');
		});
		ro.observe(outer);
		ro.observe(track);
		return () => {
			ro.disconnect();
			if (followLoopRafRef.current !== null) {
				cancelAnimationFrame(followLoopRafRef.current);
				followLoopRafRef.current = null;
			}
			followConvergeRef.current = null;
			smoothJumpRef.current = null;
			clearScrollToBottomButtonSuppression();
			clearProgrammaticBottomScrollGuard();
		};
	}, [
		hasConversation,
		currentId,
		messagesThreadId,
		trackKey,
		scheduleMessagesScrollToBottom,
		scheduleFollow,
		syncMessagesScrollState,
		clearScrollToBottomButtonSuppression,
		clearProgrammaticBottomScrollGuard,
	]);

	useEffect(() => {
		if (!hasConversation) {
			return;
		}
		const outer = messagesViewportRef.current;
		if (!outer) {
			return;
		}
		const cancelProgrammaticGuard = () => {
			// 记录真实用户输入时刻：塌缩恢复期间有输入则不自动拉回底部
			lastUserInputAtRef.current = performance.now();
			clearProgrammaticBottomScrollGuard();
			// info 已有追底帧立即取消，避免滚动事件到达前先用旧 pinned 写回底部
			if (followLoopRafRef.current !== null) {
				cancelAnimationFrame(followLoopRafRef.current);
				followLoopRafRef.current = null;
			}
			followConvergeRef.current = null;
		};
		// info 键盘滚动键：作用于视口时可滚动内容，同样视为用户接管，取消程序化贴底
		const onScrollKeydown = (event: KeyboardEvent) => {
			if (!SCROLL_KEYDOWN_CODES.has(event.key)) {
				return;
			}
			const target = event.target;
			if (target === outer || (target instanceof HTMLElement && outer.contains(target))) {
				cancelProgrammaticGuard();
			}
		};
		outer.addEventListener('wheel', cancelProgrammaticGuard, { passive: true });
		outer.addEventListener('touchstart', cancelProgrammaticGuard, { passive: true });
		outer.addEventListener('pointerdown', cancelProgrammaticGuard, { passive: true });
		outer.addEventListener('keydown', onScrollKeydown);
		return () => {
			outer.removeEventListener('wheel', cancelProgrammaticGuard);
			outer.removeEventListener('touchstart', cancelProgrammaticGuard);
			outer.removeEventListener('pointerdown', cancelProgrammaticGuard);
			outer.removeEventListener('keydown', onScrollKeydown);
		};
	}, [hasConversation, clearProgrammaticBottomScrollGuard]);

	useEffect(() => {
		if (!hasConversation) {
			return;
		}
		const track = messagesTrackRef.current;
		if (!track) {
			return;
		}
		const onMessageAnimationEnd = (event: Event) => {
			if (!pinMessagesToBottomRef.current) {
				return;
			}
			const target = event.target;
			if (
				!(target instanceof HTMLElement) ||
				!target.closest('.ref-msg-slot--user, .ref-msg-slot--assistant')
			) {
				return;
			}
			scheduleMessagesScrollToBottom();
		};
		track.addEventListener('animationend', onMessageAnimationEnd);
		track.addEventListener('animationcancel', onMessageAnimationEnd);
		return () => {
			track.removeEventListener('animationend', onMessageAnimationEnd);
			track.removeEventListener('animationcancel', onMessageAnimationEnd);
		};
	}, [hasConversation, currentId, messagesThreadId, trackKey, messages.length, scheduleMessagesScrollToBottom]);

	return {
		messagesViewportRef,
		messagesTrackRef,
		pinMessagesToBottomRef,
		showScrollToBottomButton,
		onMessagesScroll,
		scrollMessagesToBottom,
		scheduleMessagesScrollToBottom,
		registerProgrammaticBottomScrollWrite,
		syncMessagesScrollIndicators,
	};
}

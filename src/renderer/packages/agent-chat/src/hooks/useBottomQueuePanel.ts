import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type Dispatch,
	type RefObject,
	type SetStateAction,
} from 'react';
import type { BottomTodoLayoutMode } from '../components/panel/AgentBottomTodoPanel';
import type { ComposerSegment } from '../utils/composerSegments';
import type { IdeChatQueueItem } from '../types/queueTypes';
import {
	mergeQueueItemsWithDraft,
	mergeQueuedPartsWithDraft,
	queueItemToParts,
} from '../utils/queueBackfill';
import { stashFlushedQueueItems, takeFlushedQueueItems } from '../utils/queueFlushStash';
import { useBottomQueueActions } from './useBottomQueueActions';
import { usePendingQueue } from './usePendingQueue';

/** 滚动到底部的方法签名（与 AgentChatPanel 传入一致） */
type ScrollMessagesToBottom = (
	behavior?: ScrollBehavior,
	options?: { protectActivePreflight?: boolean; manual?: boolean },
) => void;

type UseBottomQueuePanelParams = {
	/** yunaShell 句柄 */
	shell: Window['yunaShell'] | undefined;
	/** 当前活跃会话线程 id */
	threadId: string | null;
	/** 与 TODO 面板共享的贴底状态（展开瞬间读取以锁定布局模式） */
	atBottomRef: RefObject<boolean>;
	/** 展开为 pushup 时立即贴底，避免列表顶出可视区 */
	scrollMessagesToBottom: ScrollMessagesToBottom;
	/** 会话渲染 key：切换会话时重置展开态与布局模式 */
	conversationRenderKey: string;
	/** 当前底部草稿片段读取器（回填合并时作为「草稿追加最后」部分；按需读取避免面板随打字重渲染） */
	composerSegmentsRef: RefObject<ComposerSegment[]>;
	/** 底部草稿 setter（编辑回填/flush 合并写入入口） */
	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	/** 队列操作失败反馈（可见提示）：失败不再静默，避免「点了没反应」 */
	onFeedback?: (ok: boolean, text: string) => void;
};

/** 退场动画时长：与 CSS 退场关键帧 220ms 一致，跑完再卸载 */
const QUEUE_LEAVE_MS = 220;

/**
 * 底部待发送队列面板的交互状态机：镜像 TODO 面板的折叠/展开/退场/自动展开逻辑，
 * 合并 usePendingQueue 的队列数据与草稿回填/合并操作；行内操作处理器在 useBottomQueueActions。
 */
export function useBottomQueuePanel({
	shell,
	threadId,
	atBottomRef,
	scrollMessagesToBottom,
	conversationRenderKey,
	composerSegmentsRef,
	setComposerSegments,
	onFeedback,
}: UseBottomQueuePanelParams) {
	// 当前线程经 ref 读取最新值，避免异步回调闭包过期；草稿由外部 getter ref 实时读取
	const threadIdRef = useRef<string | null>(threadId);
	threadIdRef.current = threadId;

	// flush 回填：队列条目（FIFO）在前、当前草稿追加最后；离屏会话先暂存，切回该会话时再回填
	const handleFlush = useCallback(
		(flushed: IdeChatQueueItem[], flushThreadId: string) => {
			if (flushed.length === 0) {
				return;
			}
			if (flushThreadId !== threadIdRef.current) {
				stashFlushedQueueItems(flushThreadId, flushed);
				return;
			}
			setComposerSegments(mergeQueueItemsWithDraft(flushed, composerSegmentsRef.current));
		},
		[setComposerSegments, composerSegmentsRef],
	);

	// 单条派发失败：离屏会话先暂存，当前会话直接回填草稿（防静默丢内容）
	const handleItemFailed = useCallback(
		(item: IdeChatQueueItem, failedThreadId: string) => {
			if (failedThreadId !== threadIdRef.current) {
				stashFlushedQueueItems(failedThreadId, [item]);
				return;
			}
			setComposerSegments(
				mergeQueuedPartsWithDraft([queueItemToParts(item)], composerSegmentsRef.current),
			);
		},
		[setComposerSegments, composerSegmentsRef],
	);

	const { items, paused, take, remove, reorder, pause, resume, terminateAndSendHead } =
		usePendingQueue({ shell, threadId, onFlush: handleFlush, onItemFailed: handleItemFailed });

	// 队列操作集合经 memo 稳定引用，供行内操作处理器复用
	const ops = useMemo(
		() => ({ take, remove, reorder, pause, resume, terminateAndSendHead }),
		[take, remove, reorder, pause, resume, terminateAndSendHead],
	);
	const actions = useBottomQueueActions({
		ops,
		paused,
		threadIdRef,
		composerSegmentsRef,
		setComposerSegments,
		onFeedback,
	});

	// 切换到某会话时，若其存在被释放/失败的暂存条目则合并进草稿（离屏补投递）
	useEffect(() => {
		if (!threadId) {
			return;
		}
		const pending = takeFlushedQueueItems(threadId);
		if (!pending || pending.length === 0) {
			return;
		}
		setComposerSegments(mergeQueueItemsWithDraft(pending, composerSegmentsRef.current));
	}, [threadId, setComposerSegments, composerSegmentsRef]);

	const [collapsed, setCollapsed] = useState(true);
	const collapsedRef = useRef(true);
	collapsedRef.current = collapsed;
	const [lockedMode, setLockedMode] = useState<BottomTodoLayoutMode | null>(null);

	// 展开瞬间按贴底状态锁定布局模式；pushup 下需下一帧贴底，避免底部消息被顶出
	const expandLocked = useCallback(
		(manual = false) => {
			const nextMode: BottomTodoLayoutMode = atBottomRef.current ? 'pushup' : 'overlay';
			setCollapsed(false);
			setLockedMode(nextMode);
			if (nextMode === 'pushup') {
				window.requestAnimationFrame(() => {
					// info 仅用户主动展开属手动行为，不受自动滚动开关限制；自动展开仍受开关约束
					scrollMessagesToBottom('auto', manual ? { manual: true } : undefined);
				});
			}
		},
		[atBottomRef, scrollMessagesToBottom]
	);

	// 用户手动切换折叠态：展开走锁定入口（标记为手动），折叠则清空布局模式以便下次重新评估
	const toggle = useCallback(() => {
		if (collapsedRef.current) {
			expandLocked(true);
		} else {
			setCollapsed(true);
			setLockedMode(null);
		}
	}, [expandLocked]);

	// 切换会话：重置为折叠并重新评估布局模式（与 TODO 面板共享贴底 ref 同步复位）
	useLayoutEffect(() => {
		atBottomRef.current = true;
		setCollapsed(true);
		setLockedMode(null);
	}, [conversationRenderKey, atBottomRef]);

	// 自动展开策略：队列由空变非空（0→1）或切换会话后已有待发送项时展开一次；清空则折叠
	const prevCountRef = useRef(0);
	const prevKeyRef = useRef(conversationRenderKey);
	useEffect(() => {
		const keyChanged = prevKeyRef.current !== conversationRenderKey;
		const prevCount = prevCountRef.current;
		prevKeyRef.current = conversationRenderKey;
		prevCountRef.current = items.length;
		if (items.length > 0 && (prevCount === 0 || keyChanged)) {
			expandLocked();
		} else if (items.length === 0) {
			setCollapsed(true);
			setLockedMode(null);
		}
	}, [items.length, conversationRenderKey, expandLocked]);

	// 延迟卸载：非空 → 空时先播放退场动画再真正隐藏，避免「啪一下消失」
	const [rendered, setRendered] = useState<IdeChatQueueItem[]>([]);
	const [leaving, setLeaving] = useState(false);
	const leaveTimerRef = useRef<number | null>(null);
	useEffect(() => {
		if (items.length > 0) {
			if (leaveTimerRef.current !== null) {
				window.clearTimeout(leaveTimerRef.current);
				leaveTimerRef.current = null;
			}
			setRendered(items);
			setLeaving(false);
			return;
		}
		if (rendered.length > 0 && !leaving) {
			setLeaving(true);
			leaveTimerRef.current = window.setTimeout(() => {
				setRendered([]);
				setLeaving(false);
				leaveTimerRef.current = null;
			}, QUEUE_LEAVE_MS);
		}
	}, [items, rendered.length, leaving]);
	useEffect(() => {
		return () => {
			if (leaveTimerRef.current !== null) {
				window.clearTimeout(leaveTimerRef.current);
			}
		};
	}, []);

	return {
		/** 延迟卸载后的渲染列表（含退场期间） */
		items: rendered,
		/** 会话级暂停标记 */
		paused,
		/** 进行中的操作键（按钮 loading/互斥） */
		busyKey: actions.busyKey,
		/** 是否应渲染面板（有内容时才显示） */
		visible: rendered.length > 0,
		/** 是否折叠 */
		isCollapsed: collapsed,
		/** 手动切换折叠 */
		onToggle: toggle,
		/** 展开时锁定的布局模式 */
		layoutMode: lockedMode ?? 'overlay',
		/** 是否处于退场动画中 */
		isLeaving: leaving,
		/** 编辑：原子取出并回填草稿 */
		onEdit: actions.onEdit,
		/** 删除单条 */
		onRemove: actions.onRemove,
		/** 拖拽排序 */
		onReorder: actions.onReorder,
		/** 终止并发送队首 */
		onTerminateAndSend: actions.onTerminateAndSend,
		/** 暂停/恢复切换 */
		onTogglePause: actions.onTogglePause,
	};
}

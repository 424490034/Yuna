/**
 * 附着在 ChatComposer 上方的「待发送队列」浮动面板（镜像 AgentBottomTodoPanel 交互）。
 *
 * 布局模式由父组件在「即将展开」那一刻按当时的贴底状态锁定，展开期间不再切换：
 * - `pushup`：list 进入正常文档流，与 head 一起占据 commandStack 内布局；
 * - `overlay`：list 通过 absolute 定位浮在 head 之上，不占布局空间。
 *
 * 折叠态只显示 head（「N 条待发送 · 下一条：<摘要>」+ 暂停/恢复按钮）；
 * 展开态展示可拖拽排序的列表，行内提供编辑/终止并发送队首/删除操作。
 */
import { memo, useCallback, useMemo, type CSSProperties } from 'react';
import {
	DndContext,
	PointerSensor,
	closestCenter,
	useSensor,
	useSensors,
	type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { TFunction } from '../../i18n';
import type { IdeChatQueueItem } from '../../types/queueTypes';
import { buildQueueItemPreview } from '../../utils/queuePreview';
import { IconPause, IconPlay } from '../common/icons';
import type { BottomTodoLayoutMode } from './AgentBottomTodoPanel';
import { AgentBottomQueueItemRow } from './AgentBottomQueueItemRow';

type Props = {
	/** 翻译函数 */
	t: TFunction;
	/** 待发送队列条目（FIFO 顺序，队首为下一条） */
	items: IdeChatQueueItem[];
	/** 会话级暂停标记 */
	paused: boolean;
	/** 是否折叠（折叠时仅显示 head 行） */
	isCollapsed: boolean;
	/** 手动切换折叠 */
	onToggle: () => void;
	/** 展开时 list 的布局模式（折叠态无视觉影响） */
	layoutMode: BottomTodoLayoutMode;
	/** 父组件已决定卸载，等待退场动画跑完 */
	isLeaving?: boolean;
	/** 进行中的操作键（按钮 loading/互斥） */
	busyKey: string | null;
	/** 编辑：原子取出并回填草稿 */
	onEdit: (item: IdeChatQueueItem) => void;
	/** 删除：从队列移除 */
	onRemove: (item: IdeChatQueueItem) => void;
	/** 拖拽排序：传回重排后的条目 id 顺序 */
	onReorder: (orderedIds: string[]) => void;
	/** 终止并发送队首 */
	onTerminateAndSend: () => void;
	/** 暂停/恢复切换 */
	onTogglePause: () => void;
};

export const AgentBottomQueuePanel = memo<Props>(function AgentBottomQueuePanel({
	t,
	items,
	paused,
	isCollapsed,
	onToggle,
	layoutMode,
	isLeaving = false,
	busyKey,
	onEdit,
	onRemove,
	onReorder,
	onTerminateAndSend,
	onTogglePause,
}) {
	// 指针传感器：距离阈值避免点击按钮时误触拖拽（与 ReorderableList 一致）
	const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
	// sortable 上下文条目 id 列表（保持与 items 顺序一致）
	const sortableIds = useMemo(() => items.map((item) => item.id), [items]);

	// 拖拽结束：按 active/over 下标重排并回传新的 id 顺序
	const handleDragEnd = useCallback(
		(event: DragEndEvent) => {
			const { active, over } = event;
			if (!over || active.id === over.id) {
				return;
			}
			const oldIndex = items.findIndex((item) => item.id === String(active.id));
			const newIndex = items.findIndex((item) => item.id === String(over.id));
			if (oldIndex < 0 || newIndex < 0) {
				return;
			}
			onReorder(arrayMove(items, oldIndex, newIndex).map((item) => item.id));
		},
		[items, onReorder],
	);

	if (items.length === 0) {
		return null;
	}

	const isOpen = !isCollapsed;
	const firstItem = items[0];
	// 折叠行摘要：取队首文本，缺失时回落到占位文案（附件型消息）
	const nextPreview = firstItem ? buildQueueItemPreview(firstItem) : null;
	const nextLabel =
		nextPreview && nextPreview.text.length > 0
			? nextPreview.text
			: t('agent.queueBottomPanel.itemFallback');

	const listStyle: CSSProperties | undefined =
		layoutMode === 'overlay'
			? { position: 'absolute', left: 0, right: 0, bottom: '100%' }
			: undefined;

	const pauseBusy = busyKey === 'pause';
	const pauseTitle = paused
		? t('agent.queueBottomPanel.resume')
		: t('agent.queueBottomPanel.pause');

	return (
		<div
			className="ref-bottom-queue-panel"
			data-state={isOpen ? 'expanded' : 'collapsed'}
			data-mode={layoutMode}
			data-leaving={isLeaving ? 'true' : undefined}
			aria-hidden={isLeaving || undefined}
		>
			{isOpen ? (
				<div className="ref-bottom-queue-list-frame" data-mode={layoutMode} style={listStyle}>
					<DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
						<SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
							<div className="ref-bottom-queue-list-scroll">
								{items.map((item, index) => (
									<AgentBottomQueueItemRow
										key={item.id}
										t={t}
										item={item}
										index={index}
										busyKey={busyKey}
										onEdit={onEdit}
										onRemove={onRemove}
										onTerminateAndSend={onTerminateAndSend}
									/>
								))}
							</div>
						</SortableContext>
					</DndContext>
				</div>
			) : null}
			<div className="ref-bottom-queue-head">
				<button
					type="button"
					className="ref-bottom-queue-head-main"
					aria-expanded={isOpen}
					onClick={onToggle}
				>
					<svg
						className="ref-bottom-queue-head-icon"
						width="14"
						height="14"
						viewBox="0 0 16 16"
						fill="none"
						stroke="currentColor"
						strokeWidth="1.5"
						strokeLinecap="round"
						strokeLinejoin="round"
						aria-hidden
					>
						<path d="M8 10V2" />
						<path d="M5 5l3-3 3 3" />
						<path d="M3 9.5V13h10V9.5" />
					</svg>
					<span className="ref-bottom-queue-head-label">
						{t('agent.queueBottomPanel.summary', { count: items.length, next: nextLabel })}
					</span>
					{paused ? (
						<span className="ref-bottom-queue-head-paused">
							{t('agent.queueBottomPanel.paused')}
						</span>
					) : null}
					<svg
						className={`ref-bottom-queue-head-chev${isOpen ? ' is-open' : ''}`}
						width="14"
						height="14"
						viewBox="0 0 16 16"
						fill="none"
						aria-hidden
					>
						<path
							d="M4 6l4 4 4-4"
							stroke="currentColor"
							strokeWidth="1.5"
							strokeLinecap="round"
							strokeLinejoin="round"
						/>
					</svg>
				</button>
				<button
					type="button"
					className="ref-bottom-queue-head-pause"
					disabled={busyKey !== null}
					aria-label={pauseTitle}
					title={pauseTitle}
					data-busy={pauseBusy ? 'true' : undefined}
					onClick={onTogglePause}
				>
					{pauseBusy ? (
						<span className="ref-bottom-queue-action-spinner" aria-hidden />
					) : paused ? (
						<IconPlay />
					) : (
						<IconPause />
					)}
				</button>
			</div>
		</div>
	);
});

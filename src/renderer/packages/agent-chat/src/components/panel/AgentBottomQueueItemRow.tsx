import { memo, useMemo } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TFunction } from '../../i18n';
import type { IdeChatQueueItem } from '../../types/queueTypes';
import { buildQueueItemPreview } from '../../utils/queuePreview';
import {
	IconCloseSmall,
	IconGripVertical,
	IconPencil,
	IconSend,
} from '../common/icons';

type Props = {
	/** 翻译函数 */
	t: TFunction;
	/** 队列条目 */
	item: IdeChatQueueItem;
	/** 在队列中的序号（0 基），队首为下一条 */
	index: number;
	/** 进行中的操作键（按钮 loading/互斥） */
	busyKey: string | null;
	/** 编辑：原子取出并回填草稿 */
	onEdit: (item: IdeChatQueueItem) => void;
	/** 删除：从队列移除 */
	onRemove: (item: IdeChatQueueItem) => void;
	/** 终止并发送队首（仅队首展示） */
	onTerminateAndSend: () => void;
};

/**
 * 队列条目行：左侧拖拽手柄（dnd-kit sortable）+ 文本/附件预览 + 右侧操作按钮
 * （编辑 / 终止并发送队首 / 删除）。dispatching 行禁用全部操作。
 */
export const AgentBottomQueueItemRow = memo<Props>(function AgentBottomQueueItemRow({
	t,
	item,
	index,
	busyKey,
	onEdit,
	onRemove,
	onTerminateAndSend,
}) {
	const preview = useMemo(() => buildQueueItemPreview(item), [item]);

	// 由计数派生展示 chip（按图片/文件/技能/命令顺序，仅非零时展示）
	const chips = useMemo(() => {
		const out: Array<{ key: string; label: string }> = [];
		if (preview.imageCount > 0) {
			out.push({ key: 'image', label: t('agent.queueBottomPanel.chip.image', { count: preview.imageCount }) });
		}
		if (preview.fileCount > 0) {
			out.push({ key: 'file', label: t('agent.queueBottomPanel.chip.file', { count: preview.fileCount }) });
		}
		if (preview.skillCount > 0) {
			out.push({ key: 'skill', label: t('agent.queueBottomPanel.chip.skill', { count: preview.skillCount }) });
		}
		if (preview.commandCount > 0) {
			out.push({ key: 'command', label: t('agent.queueBottomPanel.chip.command', { count: preview.commandCount }) });
		}
		return out;
	}, [preview, t]);

	const dispatching = item.status === 'dispatching';
	// 拖拽排序仅在非 dispatching 且无进行中操作时可用
	const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
		useSortable({ id: item.id, disabled: dispatching || busyKey !== null });
	// dnd-kit 位移样式（与 ReorderableList 一致：transform + transition）
	const sortableStyle = { transform: CSS.Translate.toString(transform), transition };

	const anyBusy = busyKey !== null;
	const editBusy = busyKey === `take:${item.id}`;
	const removeBusy = busyKey === `remove:${item.id}`;
	const terminateBusy = busyKey === 'terminate';
	// dispatching 行全禁用；有进行中操作时全部按钮禁用（含自身，避免重复提交）
	const actionsDisabled = dispatching || anyBusy;

	return (
		<div
			ref={setNodeRef}
			style={sortableStyle}
			className={`ref-bottom-queue-item${dispatching ? ' is-dispatching' : ''}${isDragging ? ' is-dragging' : ''}`}
		>
			<button
				type="button"
				ref={setActivatorNodeRef}
				className="ref-bottom-queue-drag"
				aria-label={t('agent.queueBottomPanel.drag')}
				title={t('agent.queueBottomPanel.drag')}
				disabled={dispatching || anyBusy}
				{...attributes}
				{...listeners}
			>
				<IconGripVertical />
			</button>
			<span className="ref-bottom-queue-item-index">{index + 1}</span>
			<div className="ref-bottom-queue-item-body">
				<span className="ref-bottom-queue-item-text">
					{preview.text.length > 0 ? preview.text : t('agent.queueBottomPanel.itemFallback')}
				</span>
				{chips.length > 0 ? (
					<span className="ref-bottom-queue-item-chips">
						{chips.map((chip) => (
							<span key={chip.key} className="ref-bottom-queue-chip">
								{chip.label}
							</span>
						))}
					</span>
				) : null}
				{dispatching ? (
					<span className="ref-bottom-queue-item-status">
						{t('agent.queueBottomPanel.status.dispatching')}
					</span>
				) : null}
			</div>
			<div className="ref-bottom-queue-item-actions">
				{index === 0 ? (
					<button
						type="button"
						className="ref-bottom-queue-action"
						data-variant="send"
						data-busy={terminateBusy ? 'true' : undefined}
						disabled={actionsDisabled}
						aria-label={t('agent.queueBottomPanel.action.terminateAndSend')}
						title={t('agent.queueBottomPanel.action.terminateAndSend')}
						onClick={onTerminateAndSend}
					>
						{terminateBusy ? <span className="ref-bottom-queue-action-spinner" aria-hidden /> : <IconSend />}
					</button>
				) : null}
				<button
					type="button"
					className="ref-bottom-queue-action"
					data-variant="edit"
					data-busy={editBusy ? 'true' : undefined}
					disabled={actionsDisabled}
					aria-label={t('agent.queueBottomPanel.action.edit')}
					title={t('agent.queueBottomPanel.action.edit')}
					onClick={() => onEdit(item)}
				>
					{editBusy ? <span className="ref-bottom-queue-action-spinner" aria-hidden /> : <IconPencil />}
				</button>
				<button
					type="button"
					className="ref-bottom-queue-action"
					data-variant="remove"
					data-busy={removeBusy ? 'true' : undefined}
					disabled={actionsDisabled}
					aria-label={t('agent.queueBottomPanel.action.remove')}
					title={t('agent.queueBottomPanel.action.remove')}
					onClick={() => onRemove(item)}
				>
					{removeBusy ? <span className="ref-bottom-queue-action-spinner" aria-hidden /> : <IconCloseSmall />}
				</button>
			</div>
		</div>
	);
});

/**
 * ExplorerOpenEditorsRow — 「已打开的编辑器」单行（图标 + 名称 + 目录 + 悬停动作）：
 * 预览态斜体、未保存圆点、固定/关闭按钮、中键关闭、拖拽悬停指示线与行级 drag 事件透传。
 */

import {
	memo,
	useCallback,
	type DragEvent,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
} from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { ExplorerFileIcon } from '../fileIcons';
import { ExplorerCodicon, CodiconCode } from '../ExplorerCodicon';
import type { EditorTab } from '../../components/editor/EditorTabBar';
import type { UseOpenEditorsDragResult } from '../useOpenEditorsDrag';

/** 标签行（22px，与树行一致；拖拽悬停时按落点显示插入指示线） */
const EditorRow = styled.div<{ $active: boolean; $dropBefore?: boolean; $dropAfter?: boolean }>`
	display: flex;
	align-items: center;
	height: 22px;
	padding: 0 8px 0 20px;
	cursor: pointer;
	color: var(--void-fg-1);
	background: ${(p) => (p.$active ? 'var(--void-accent-soft, rgba(64, 140, 255, 0.16))' : 'transparent')};
	&:hover {
		background: var(--surface-tint-soft, rgba(127, 127, 127, 0.1));
	}
	&[aria-droptarget='true'] {
		box-shadow: ${(p) =>
			p.$dropBefore
				? 'inset 0 2px 0 var(--void-accent)'
				: p.$dropAfter
					? 'inset 0 -2px 0 var(--void-accent)'
					: 'none'};
	}
`;

/** 名称（主文本，超长省略；预览态斜体） */
const RowName = styled.span<{ $preview?: boolean }>`
	flex: 0 1 auto;
	max-width: 60%;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 13px;
	font-style: ${(p) => (p.$preview ? 'italic' : 'normal')};
`;

/** 路径描述（次要文本，弱化色） */
const RowPath = styled.span`
	flex: 1 1 auto;
	min-width: 0;
	margin-left: 6px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: 11px;
	color: var(--void-fg-3);
`;

/** 图标槽（16px，与树行图标尺寸一致） */
const IconSlot = styled.span`
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex-shrink: 0;
	width: 16px;
	margin-right: 6px;
`;

/** 未保存圆点（悬停或行内聚焦时让位给动作按钮） */
const DirtyDot = styled.span`
	display: inline-flex;
	align-items: center;
	margin-left: 4px;
	font-size: 10px;
	color: var(--void-fg-3);
	${EditorRow}:hover &,
	${EditorRow}:focus-within & {
		display: none;
	}
`;

/** 行内动作区（悬停或行内聚焦时浮现，键盘可达） */
const RowActions = styled.span`
	display: none;
	align-items: center;
	gap: 2px;
	margin-left: 4px;
	${EditorRow}:hover &,
	${EditorRow}:focus-within & {
		display: inline-flex;
	}
`;

/** 行内动作按钮（固定 / 关闭同规格） */
const RowActionButton = styled.button`
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 18px;
	height: 18px;
	padding: 0;
	border: none;
	border-radius: 4px;
	background: transparent;
	color: var(--void-fg-2);
	cursor: pointer;
	&:hover {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
`;

/** 固定字形码位（pin） */
const PIN_CODICON = 0xeb2b;

/** 行组件 props */
export type ExplorerOpenEditorsRowProps = {
	/** 行数据（tab + 预计算展示字段） */
	row: { tab: EditorTab; name: string; dir: string };
	/** 是否活动标签（高亮底色） */
	active: boolean;
	/** 行关闭回调 */
	onClose: (tabId: string) => void;
	/** 行激活回调 */
	onActivate: (tabId: string) => void;
	/** 行是否可拖拽（拖出开档恒允许；内部重排由 drag hook 门禁） */
	dragEnabled: boolean;
	/** 行级拖拽回调集（drag hook 提供） */
	drag: UseOpenEditorsDragResult;
	/** 所属分组 id（外部文件投放定位分组；平铺视图缺省） */
	groupId?: string;
	/** 固定（取消预览态）回调；缺省不渲染固定按钮 */
	onUnpin?: (tabId: string) => void;
};

/**
 * 单行渲染。
 * @param p 行数据与回调
 */
export const ExplorerOpenEditorsRow = memo(function ExplorerOpenEditorsRow(p: ExplorerOpenEditorsRowProps) {
	const { t } = useI18n();
	/** 解构回调（保持 useCallback 依赖数组精确） */
	const { onClose, onUnpin, onActivate, drag, groupId, dragEnabled, active } = p;
	/** 行内 tab（缩短引用） */
	const tab = p.row.tab;
	/** 拖拽指示线落点（本行是否为目标行与方向） */
	const dropBefore = drag.dropTarget?.tabId === tab.id && drag.dropTarget.position === 'before';
	/** 拖拽指示线落点（本行下半区） */
	const dropAfter = drag.dropTarget?.tabId === tab.id && drag.dropTarget.position === 'after';
	/** 是否渲染固定按钮（预览态且上层提供固定回调） */
	const showPin = tab.preview === true && onUnpin != null;
	/** 关闭按钮点击（阻止行激活冒泡） */
	const handleClose = useCallback(
		(e: ReactMouseEvent) => {
			e.stopPropagation();
			onClose(tab.id);
		},
		[onClose, tab.id],
	);
	/** 固定按钮点击（阻止行激活冒泡；预览态转常驻） */
	const handleUnpin = useCallback(
		(e: ReactMouseEvent) => {
			e.stopPropagation();
			onUnpin?.(tab.id);
		},
		[onUnpin, tab.id],
	);
	/** 行点击激活 */
	const handleActivate = () => onActivate(tab.id);
	/** 行键盘激活（Enter / Space） */
	const handleKeyDown = (e: ReactKeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			onActivate(tab.id);
		}
	};
	/** 中键按下即阻止浏览器自动滚动（关闭动作由 onAuxClick 承担） */
	const handleMouseDown = (e: ReactMouseEvent) => {
		if (e.button === 1) {
			e.preventDefault();
		}
	};
	/** 中键关闭标签（阻止中键默认滚动） */
	const handleAuxClick = (e: ReactMouseEvent) => {
		if (e.button !== 1) {
			return;
		}
		e.preventDefault();
		onClose(tab.id);
	};
	/** 行拖拽事件（hook 回调绑本行 tab id） */
	const onDragStart = (e: DragEvent) => drag.handleDragStart(e, tab.id);
	/** 行拖拽悬停（携带分组 id 供外部投放定位） */
	const onDragOver = (e: DragEvent) => drag.handleDragOver(e, tab.id, groupId);
	/** 行拖拽离开 */
	const onDragLeave = (e: DragEvent) => drag.handleDragLeave(e, tab.id);
	/** 行投放（携带分组 id 供外部投放定位） */
	const onDrop = (e: DragEvent) => drag.handleDrop(e, tab.id, groupId);
	return (
		<EditorRow
			$active={active}
			$dropBefore={dropBefore}
			$dropAfter={dropAfter}
			role="button"
			tabIndex={0}
			aria-droptarget={drag.dropTarget?.tabId === tab.id ? 'true' : undefined}
			draggable={dragEnabled}
			onDragStart={onDragStart}
			onDragOver={onDragOver}
			onDragLeave={onDragLeave}
			onDrop={onDrop}
			onDragEnd={drag.handleDragEnd}
			onMouseDown={handleMouseDown}
			onClick={handleActivate}
			onAuxClick={handleAuxClick}
			onKeyDown={handleKeyDown}
		>
			<IconSlot>
				<ExplorerFileIcon fileName={p.row.name} isDirectory={false} expanded={false} />
			</IconSlot>
			<RowName $preview={tab.preview === true} title={tab.filePath}>
				{p.row.name}
			</RowName>
			<RowPath title={tab.filePath}>{p.row.dir}</RowPath>
			{tab.dirty ? (
				<DirtyDot role="img" aria-label={t('explorer.openEditorsDirty')} title={t('explorer.openEditorsDirty')}>
					●
				</DirtyDot>
			) : null}
			<RowActions>
				{showPin ? (
					<RowActionButton
						type="button"
						title={t('explorer.openEditorsPin')}
						aria-label={t('explorer.openEditorsPin')}
						onClick={handleUnpin}
					>
						<ExplorerCodicon code={PIN_CODICON} />
					</RowActionButton>
				) : null}
				<RowActionButton type="button" aria-label={t('common.close')} onClick={handleClose}>
					<ExplorerCodicon code={CodiconCode.close} />
				</RowActionButton>
			</RowActions>
		</EditorRow>
	);
});

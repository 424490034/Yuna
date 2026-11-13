/**
 * ExplorerOpenEditorsRow — 「已打开的编辑器」单行（图标 + 名称 + 目录 + 关闭钮）：
 * 预览态斜体、中键关闭、拖拽悬停指示线与行级 drag 事件透传。
 */

import { memo, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { ExplorerFileIcon } from '../fileIcons';
import { ExplorerCodicon, CodiconCode } from '../ExplorerCodicon';
import type { EditorTab } from '../../components/editor/EditorTabBar';
import type { OpenEditorsDropPosition } from '../openEditorsCore';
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

/** 悬停关闭按钮 */
const CloseButton = styled.button`
	display: none;
	align-items: center;
	justify-content: center;
	width: 18px;
	height: 18px;
	margin-left: 4px;
	padding: 0;
	border: none;
	border-radius: 4px;
	background: transparent;
	color: var(--void-fg-2);
	cursor: pointer;
	${EditorRow}:hover & {
		display: inline-flex;
	}
	&:hover {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
`;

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
	/** 是否允许拖拽（非编辑器顺序排序模式下禁用重排与拖出） */
	dragEnabled: boolean;
	/** 行级拖拽回调集（drag hook 提供） */
	drag: UseOpenEditorsDragResult;
};

/**
 * 单行渲染。
 * @param p 行数据与回调
 */
export const ExplorerOpenEditorsRow = memo(function ExplorerOpenEditorsRow(p: ExplorerOpenEditorsRowProps) {
	const { t } = useI18n();
	/** 行内 tab（缩短引用） */
	const tab = p.row.tab;
	/** 拖拽指示线落点（本行是否为目标行与方向） */
	const dropBefore = p.drag.dropTarget?.tabId === tab.id && p.drag.dropTarget.position === 'before';
	/** 拖拽指示线落点（本行下半区） */
	const dropAfter = p.drag.dropTarget?.tabId === tab.id && p.drag.dropTarget.position === 'after';
	/** 关闭按钮点击（阻止行激活冒泡） */
	const handleClose = (e: ReactMouseEvent) => {
		e.stopPropagation();
		p.onClose(tab.id);
	};
	/** 行点击激活 */
	const handleActivate = () => p.onActivate(tab.id);
	/** 行键盘激活（Enter / Space） */
	const handleKeyDown = (e: ReactKeyboardEvent) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			p.onActivate(tab.id);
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
		p.onClose(tab.id);
	};
	/** 行拖拽事件（hook 回调绑本行 tab id） */
	const onDragStart = (e: DragEvent) => p.drag.handleDragStart(e, tab.id);
	/** 行拖拽悬停 */
	const onDragOver = (e: DragEvent) => p.drag.handleDragOver(e, tab.id);
	/** 行拖拽离开 */
	const onDragLeave = (e: DragEvent) => p.drag.handleDragLeave(e, tab.id);
	/** 行投放 */
	const onDrop = (e: DragEvent) => p.drag.handleDrop(e, tab.id);
	return (
		<EditorRow
			$active={p.active}
			$dropBefore={dropBefore}
			$dropAfter={dropAfter}
			role="button"
			tabIndex={0}
			aria-droptarget={p.drag.dropTarget?.tabId === tab.id ? 'true' : undefined}
			draggable={p.dragEnabled}
			onDragStart={onDragStart}
			onDragOver={onDragOver}
			onDragLeave={onDragLeave}
			onDrop={onDrop}
			onDragEnd={p.drag.handleDragEnd}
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
			{tab.dirty ? <span aria-label={t('common.save')}>●</span> : null}
			<CloseButton type="button" aria-label={t('common.close')} onClick={handleClose}>
				<ExplorerCodicon code={CodiconCode.close} />
			</CloseButton>
		</EditorRow>
	);
});

/** 落点位置类型再导出（父组件列表映射用） */
export type { OpenEditorsDropPosition };

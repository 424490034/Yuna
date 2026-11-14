/**
 * EditorOpenEditorsSection — 侧栏「已打开的编辑器」分节的挂载包装：
 * 透传分节全部数据/回调，并按 explorer.openEditors.minVisible 限制列表最大可见行数。
 */

import { memo } from 'react';
import styled from 'styled-components';
import {
	ExplorerOpenEditors,
	type ExplorerOpenEditorsProps,
} from '../../explorer/components/ExplorerOpenEditors';

/** 单行高度（与分节行高一致，用于把可见行数换算为像素上限） */
const ROW_HEIGHT_PX = 22;

/** 分节头预留高度（限高只约束列表行数时保留头部空间） */
const HEADER_HEIGHT_PX = 28;

/** 限高容器（0 行表示不限制；超出行数时容器内滚动） */
const Clamp = styled.div<{ $maxRows: number }>`
	flex-shrink: 0;
	${(p) =>
		p.$maxRows > 0
			? `max-height: ${p.$maxRows * ROW_HEIGHT_PX + HEADER_HEIGHT_PX}px; overflow-y: auto;`
			: ''}
`;

/** 包装组件 props（分节 props + 最小可见行数） */
export type EditorOpenEditorsSectionProps = ExplorerOpenEditorsProps & {
	/** 最小可见行数（0 表示不限制最大高度） */
	minVisible: number;
};

/**
 * 已打开的编辑器分节挂载包装。
 * @param p 分节数据/回调与最小可见行数
 */
export const EditorOpenEditorsSection = memo(function EditorOpenEditorsSection(p: EditorOpenEditorsSectionProps) {
	/** 限高行数（负值按 0 处理） */
	const maxRows = p.minVisible > 0 ? p.minVisible : 0;
	return (
		<Clamp $maxRows={maxRows}>
			<ExplorerOpenEditors
				tabs={p.tabs}
				activeTabId={p.activeTabId}
				onActivate={p.onActivate}
				onClose={p.onClose}
				onCloseAll={p.onCloseAll}
				onSaveAll={p.onSaveAll}
				onReorder={p.onReorder}
				saving={p.saving}
				resolveTabAbsPath={p.resolveTabAbsPath}
				groups={p.groups}
				onSaveGroup={p.onSaveGroup}
				onCloseGroup={p.onCloseGroup}
				onUnpin={p.onUnpin}
				onDropExternal={p.onDropExternal}
				resolveDroppedFilePath={p.resolveDroppedFilePath}
				savingGroupId={p.savingGroupId}
				closingGroupId={p.closingGroupId}
			/>
		</Clamp>
	);
});

/**
 * ExplorerRowsView — 资源管理器虚拟行渲染区（内联新建行、重命名行与普通行）。
 * 只负责行渲染与拖放事件接线，行数据、选择与装饰由树层传入。
 */

import type React from 'react';
import type { TFunction } from '../../i18n';
import type { ExplorerSelectionState } from '../behaviorTable';
import type { ExplorerIndentGuidesMode } from '../explorerSettings';
import type { ExplorerFilterRange } from '../explorerFilterCore';
import type { ExplorerRow } from '../flattenRows';
import type { ExplorerClipboardState } from '../types';
import type { UseExplorerInlineEditResult } from '../useExplorerInlineEdit';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';
import { ExplorerInlineInput } from './ExplorerInlineInput';
import { ExplorerRowView } from './ExplorerRow';

/** 虚拟行（虚拟器产出子集） */
export type ExplorerVirtualItem = {
	/** 行索引 */
	index: number;
	/** 顶部偏移 */
	start: number;
	/** 行高 */
	size: number;
};

/** 拖放接线 */
export type ExplorerRowsDragBinding = {
	/** 当前投放高亮行键 */
	targetKey: string | null;
	/** 投放插入位指示 */
	indicator: { key: string; position: 'before' | 'after' } | null;
	/** 行拖拽开始 */
	onDragStart: (e: React.DragEvent<Element>, row: ExplorerRow) => void;
	/** 行拖拽经过 */
	onDragOver: (e: React.DragEvent<Element>, row: ExplorerRow) => void;
	/** 行拖拽离开 */
	onDragLeave: (e: React.DragEvent<Element>, row: ExplorerRow) => void;
	/** 行投放 */
	onDrop: (e: React.DragEvent<Element>, row: ExplorerRow) => void;
	/** 拖拽结束 */
	onDragEnd: () => void;
};

/** git 装饰接线 */
export type ExplorerRowsGitBinding = {
	/** 行 git 状态字母 */
	labelOf: (row: ExplorerRow) => string;
	/** 状态字母本地化名 */
	statusName: (label: string) => string;
	/** 目录气泡 title */
	bubbleTitleOf: (row: ExplorerRow) => string;
	/** 目录是否展示气泡 */
	showBubbleOf: (row: ExplorerRow) => boolean;
	/** 颜色装饰开关 */
	colorsEnabled: boolean;
	/** 徽标装饰开关 */
	badgesEnabled: boolean;
};

/** 组件 props */
export type ExplorerRowsViewProps = {
	/** 虚拟项（已按滚动窗口裁剪） */
	virtualItems: readonly ExplorerVirtualItem[];
	/** 虚拟滚动总高度 */
	totalSize: number;
	/** 可见行 */
	rows: ExplorerRow[];
	/** 新建输入行插入位 */
	inlineSpot: { index: number; depth: number } | null;
	/** 内联编辑状态 */
	inlineEdit: UseExplorerInlineEditResult;
	/** 选择状态 */
	selection: ExplorerSelectionState;
	/** 行是否展开 */
	isRowExpanded: (row: ExplorerRow) => boolean;
	/** 缩进步长 */
	indentStep: number;
	/** 缩进参考线模式 */
	indentGuides: ExplorerIndentGuidesMode;
	/** git 装饰接线 */
	git: ExplorerRowsGitBinding;
	/** 共享剪贴板（剪切态行样式） */
	clipboard: ExplorerClipboardState;
	/** 失联根键集合 */
	missingRootKeys: ReadonlySet<string>;
	/** 根加载失败集合 */
	rootErrorKeys: ReadonlySet<string>;
	/** 焦点行祖先链层数 */
	activeDepthOf: (row: ExplorerRow) => number;
	/** 拖放接线 */
	drag: ExplorerRowsDragBinding;
	/** 行命中高亮区间 */
	highlightByKey: Map<string, ExplorerFilterRange[]>;
	/** 目录后代命中数 */
	countByKey: Map<string, number>;
	/** 行级只读判定 */
	isRowReadonly: (row: ExplorerRow) => boolean;
	/** 目录行加载中判定 */
	isPendingDir: (key: string) => boolean;
	/** 压缩链激活段索引 */
	activeSegmentIndexFor: (key: string) => number | undefined;
	/** 截断提示总数查询 */
	truncatedTotal: (rootKey: string, rel: string) => number;
	/** 是否允许拖拽 */
	dragEnabled: boolean;
	/** 行所属根是否有动作桥 */
	hasActionsOf: (rootKey: string) => boolean;
	/** 翻译函数 */
	t: TFunction;
};

/**
 * 虚拟行渲染区。
 * @param p 行数据、装饰与事件接线
 */
export function ExplorerRowsView(p: ExplorerRowsViewProps) {
	const inlineEdit = p.inlineEdit;
	return (
		<div className="monaco-list-rows" style={{ height: p.totalSize }}>
			{p.virtualItems.map((vi) => {
				// 新建输入行（VS Code：作为目标目录最后一个子项内联插入）
				if (p.inlineSpot && vi.index === p.inlineSpot.index) {
					return (
						<div
							key="__inline-new__"
							style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
						>
							<ExplorerInlineInput state={inlineEdit} depth={p.inlineSpot.depth} indentStep={p.indentStep} />
						</div>
					);
				}
				/** 插入位之后的虚拟行索引回退 1 映射到真实行 */
				const rowIndex = p.inlineSpot && vi.index > p.inlineSpot.index ? vi.index - 1 : vi.index;
				const row = p.rows[rowIndex];
				// 内联编辑行替换目标行（重命名；按「所属根 + 相对路径」精确匹配：多根同名条目不串行）
				if (inlineEdit.edit && inlineEdit.edit.kind === 'rename' && row.node.rootKey === inlineEdit.edit.rootKey && row.node.rel === inlineEdit.edit.rel) {
					return (
						<div
							key={row.key}
							style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
						>
							<ExplorerInlineInput state={inlineEdit} depth={row.depth} rowKey={row.key} indentStep={p.indentStep} />
						</div>
					);
				}
				/** 根行加载失败（模型上报的根级错误） */
				const rootFailed = row.node.rel === '' && p.rootErrorKeys.has(row.node.rootKey);
				/** 主根行判定（主根不参与根重排，禁止拖拽；参考根仍可拖拽重排） */
				const isMainRootRow = row.node.rel === '' && row.node.rootKey === MAIN_ROOT_KEY;
				/** 行 git 状态字母（多次读取合并为一次） */
				const gitLabel = p.git.labelOf(row);
				return (
					<ExplorerRowView
						key={row.key}
						row={row}
						indentStep={p.indentStep}
						indentGuides={p.indentGuides}
						selected={p.selection.selected.has(row.key)}
						focused={p.selection.focusKey === row.key}
						expanded={p.isRowExpanded(row)}
						expandable={row.node.kind === 'dir' || row.nestedCount > 0}
						truncationHint={
							row.isTruncationMarker ? p.t('explorer.dirTruncated', { total: p.truncatedTotal(row.node.rootKey, row.node.rel) }) : undefined
						}
						gitLabel={gitLabel}
						gitBadge={row.node.kind === 'file' && gitLabel !== 'I' ? gitLabel : ''}
						gitStatusName={p.git.statusName}
						bubbleTitle={p.git.bubbleTitleOf(row)}
						gitColorsEnabled={p.git.colorsEnabled}
						gitBadgesEnabled={p.git.badgesEnabled}
						showBubble={p.git.showBubbleOf(row)}
						cut={p.clipboard?.mode === 'cut' && p.clipboard.rootKey === row.node.rootKey && p.clipboard.items.some((i) => i.rel === row.node.rel)}
						missing={(p.missingRootKeys.has(row.node.rootKey) && row.node.rel === '') || rootFailed}
						missingSuffix={
							rootFailed
								? p.t('explorer.rootUnresolvedSuffix')
								: p.missingRootKeys.has(row.node.rootKey) && row.node.rel === ''
									? p.t('app.folderMissingSuffix')
									: ''
						}
						missingTitle={rootFailed ? p.t('explorer.dirLoadFailedTitle') : p.t('explorer.folderUnresolved')}
						activeDepth={p.activeDepthOf(row)}
						dropTarget={p.drag.targetKey === row.key}
						dropPosition={p.drag.indicator?.key === row.key ? p.drag.indicator.position : undefined}
						matchRanges={p.highlightByKey.get(row.key)}
						matchCount={p.countByKey.get(row.key)}
						symlinkTitle={p.t('explorer.symlink')}
						readOnly={p.isRowReadonly(row)}
						readOnlyTitle={p.t('explorer.readonly')}
						loading={row.node.kind === 'dir' && p.isRowExpanded(row) && p.isPendingDir(row.key)}
						loadingTitle={p.t('explorer.loading')}
						activeSegmentIndex={p.activeSegmentIndexFor(row.key)}
						compressedLabel={p.t('explorer.compressedSegment')}
						style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
						draggable={p.dragEnabled && p.hasActionsOf(row.node.rootKey) && !isMainRootRow}
						onDragStart={(e) => p.drag.onDragStart(e, row)}
						onDragOver={(e) => p.drag.onDragOver(e, row)}
						onDragLeave={(e) => p.drag.onDragLeave(e, row)}
						onDrop={(e) => p.drag.onDrop(e, row)}
						onDragEnd={p.drag.onDragEnd}
					/>
				);
			})}
		</div>
	);
}

import { memo, type ReactNode } from 'react';
import { GridView } from './grid/GridView';
import type { UseGridLayoutApi } from '../../../../../../agent-chat/src/components/editor/grid/useGridLayout';
import { EditorGroupView } from './groups/EditorGroupView';
import type { EditorTabInteractionProps } from './groups/EditorTabsControl';
import type { EditorTabContextAction } from './groups/EditorTabContextMenu';
import type { EditorGroupsCoreApi } from '../../../../../../agent-chat/src/hooks/useEditorGroups';
import type { EditorTab } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

/** 编辑器区 zone 根：装配 GridView（组网格）+ 组视图 + 各组常驻编辑器面板 */
export type EditorPartGridProps = {
	/** i18n */
	t: TFunction;
	/** grid 布局 API */
	grid: UseGridLayoutApi;
	/** 分组服务 API */
	groupsApi: EditorGroupsCoreApi;
	/** tab 对象池（按 id 查记录渲染标签） */
	openTabs: EditorTab[];
	/** 单例中心视图覆盖（plan/team/teamWorkflow，覆盖整个编辑器区） */
	singletonOverlay?: ReactNode;
	/** 激活组内标签（含组焦点切换 + 内容加载，由上层 glue 注入） */
	onSelectTab: (groupId: string, tabId: string) => void;
	/** 关闭组内标签（含脏确认与池清理，由上层 glue 注入） */
	onCloseTab: (groupId: string, tabId: string) => void;
	/** 关闭空组（组数下限 1 由服务处理） */
	onCloseEmptyGroup?: (groupId: string) => void;
	/** 右键菜单动作分发（上层 glue 落具体命令） */
	onContextAction?: (groupId: string, tabId: string, action: EditorTabContextAction['id']) => void;
	/** 跨组/组内拖放分发（重排/并入/边缘拆分） */
	onDropIntoGroup?: (
		sourceGroupId: string,
		tabId: string,
		targetGroupId: string,
		opts: { toIndex?: number; zone?: 'left' | 'right' | 'up' | 'down' | 'center'; copy: boolean }
	) => void;
	/** 操作系统文件/文件夹拖入某组（文件=原地打开进编辑器，文件夹=打开为工作区） */
	onDropExternalFiles?: (
		targetGroupId: string,
		zone: 'left' | 'right' | 'up' | 'down' | 'center',
		dropped: { files: File[]; directories: File[] }
	) => void;
	/** 资源管理器树拖出某组（uri-list 承载 file:// URI；上层换算归属根后开档） */
	onDropExplorerDragOut?: (
		targetGroupId: string,
		zone: 'left' | 'right' | 'up' | 'down' | 'center',
		absPaths: string[]
	) => void;
	/** 「已打开的编辑器」行拖出某组（uri-list 解析出的绝对路径批次，在该组打开） */
	onDropOpenEditorsDragOut?: (uris: string[], targetGroupId: string) => void;
	/** 默认拆分方向（命中矩阵参数） */
	sideBySideDirection?: 'right' | 'down';
	/** 标签显示模式（multiple/single/none） */
	showTabs?: 'multiple' | 'single' | 'none';
	/** 脏标签高亮 */
	highlightModifiedTabs?: boolean;
	/** 标签尺寸策略（fit/shrink/fixed） */
	tabSizing?: 'fit' | 'shrink' | 'fixed';
	/** 钉住区标签尺寸（normal/compact/shrink） */
	pinnedTabSizing?: 'normal' | 'compact' | 'shrink';
	/** 拆分开关（splitOnDragAndDrop） */
	enableSplitting?: boolean;
	/** Ctrl/Cmd 切换标签选中态（多选模型） */
	onToggleSelection?: (groupId: string, tabId: string) => void;
	/** Shift 范围选 */
	onRangeSelection?: (groupId: string, tabId: string) => void;
	/** 无修饰键 mouseup 清除多选 */
	onMouseUpClearSelection?: (groupId: string) => void;
	/** fixed 模式标签最小宽度（px） */
	tabSizingFixedMinWidth?: number;
	/** fixed 模式标签最大宽度（px） */
	tabSizingFixedMaxWidth?: number;
	/** 空组菜单动作（拆分方向/关闭组） */
	onEmptyGroupAction?: (
		groupId: string,
		action: 'splitUp' | 'splitDown' | 'splitLeft' | 'splitRight' | 'closeGroup'
	) => void;
	/** 点击组内任意位置激活该组（组焦点语义，由上层注入分组服务 activateGroup） */
	onActivateGroup?: (groupId: string) => void;
	/** 各组常驻编辑器面板渲染（每组一个实例：组切换零迁移零闪烁，各组显示各自活动 tab） */
	renderGroupPane?: (groupId: string) => ReactNode;
	/** 各组标题动作栏渲染（标签条右侧：diff 导航/拆分/更多菜单） */
	renderTitleActions?: (groupId: string) => ReactNode;
	/** tab 单元交互装配面（双击 pin/Close Others/滚轮/悬停切换/badge/设置/空白区动作） */
	tabInteractions?: EditorTabInteractionProps;
};

/** 编辑器分组网格 zone 根组件 */
export const EditorPartGrid = memo(function EditorPartGrid({
	grid,
	groupsApi,
	openTabs,
	singletonOverlay,
	onSelectTab,
	onCloseTab,
	onCloseEmptyGroup,
	onContextAction,
	onDropIntoGroup,
	onDropExternalFiles,
	onDropExplorerDragOut,
	onDropOpenEditorsDragOut,
	sideBySideDirection = 'right',
	showTabs = 'multiple',
	highlightModifiedTabs = false,
	tabSizing = 'fit',
	pinnedTabSizing = 'normal',
	enableSplitting = true,
	onToggleSelection,
	onRangeSelection,
	onMouseUpClearSelection,
	tabSizingFixedMinWidth = 50,
	tabSizingFixedMaxWidth = 160,
	onEmptyGroupAction,
	onActivateGroup,
	renderGroupPane,
	renderTitleActions,
	tabInteractions,
}: EditorPartGridProps) {
	return (
		<div className="ref-editor-part">
			<GridView
				root={grid.root}
				maximizedId={grid.maximizedId}
				renderLeaf={(leaf) => {
					const group = groupsApi.groups.find((g) => g.id === leaf.id);
					const isActiveGroup = groupsApi.activeGroupId === leaf.id;
					const pinnedSet = group?.pinnedTabIds ?? [];
					const previewId = group?.previewTabId ?? null;
					const stickySet = group?.stickyTabIds ?? [];
					const selectedSet = group?.selectedTabIds ?? [];
					const tabs = (group?.tabIds ?? [])
						.map((id) => openTabs.find((tab) => tab.id === id))
						.filter((tab): tab is EditorTab => tab != null)
						// 组内预览/固定/钉住/多选状态映射到池记录视图（池记录本体由 glue 同步）
						.map((tab) => ({
							...tab,
							pinned: pinnedSet.includes(tab.id) || undefined,
							preview: previewId === tab.id || undefined,
							sticky: stickySet.includes(tab.id) || undefined,
							selected: selectedSet.includes(tab.id) || undefined,
						}));
					return (
						<EditorGroupView
							groupId={leaf.id}
							isActiveGroup={isActiveGroup}
							tabs={tabs}
							activeTabId={group?.activeTabId ?? null}
							onSelectTab={onSelectTab}
							onCloseTab={onCloseTab}
							onCloseEmptyGroup={onCloseEmptyGroup}
							onContextAction={onContextAction}
							onDropIntoGroup={
								onDropIntoGroup
									? (sourceGroupId, tabId, targetGroupId, zone, copy) =>
											onDropIntoGroup(sourceGroupId, tabId, targetGroupId, {
												zone,
												copy,
											})
									: undefined
							}
							onDropExternalFiles={onDropExternalFiles}
							onDropExplorerDragOut={onDropExplorerDragOut}
							onDropOpenEditorsDragOut={onDropOpenEditorsDragOut}
							sideBySideDirection={sideBySideDirection}
							showTabs={showTabs}
							highlightModifiedTabs={highlightModifiedTabs}
							tabSizing={tabSizing}
							pinnedTabSizing={pinnedTabSizing}
							enableSplitting={enableSplitting}
							onToggleSelection={onToggleSelection}
							onRangeSelection={onRangeSelection}
							onMouseUpClearSelection={onMouseUpClearSelection}
							tabSizingFixedMinWidth={tabSizingFixedMinWidth}
							tabSizingFixedMaxWidth={tabSizingFixedMaxWidth}
							onEmptyGroupAction={onEmptyGroupAction}
							onActivateGroup={onActivateGroup}
							editorPane={renderGroupPane ? renderGroupPane(leaf.id) : null}
							titleActions={renderTitleActions ? renderTitleActions(leaf.id) : null}
							tabInteractions={tabInteractions}
						/>
					);
				}}
				onResize={grid.resizeChildren}
			/>
			{/* 单例中心视图覆盖（plan/team 工作流） */}
			{singletonOverlay != null ? (
				<div className="ref-editor-part-singleton">{singletonOverlay}</div>
			) : null}
		</div>
	);
});

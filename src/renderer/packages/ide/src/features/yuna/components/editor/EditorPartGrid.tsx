import { createPortal } from 'react-dom';
import { memo, useState, type ReactNode } from 'react';
import { GridView } from './grid/GridView';
import type { UseGridLayoutApi } from './grid/useGridLayout';
import { EditorGroupView } from './groups/EditorGroupView';
import type { EditorTabContextAction } from './groups/EditorTabContextMenu';
import type { EditorGroupsCoreApi } from '../../hooks/useEditorGroups';
import type { EditorTab } from './EditorTabBar';
import type { TFunction } from '../../i18n';

/** 编辑器区 zone 根：装配 GridView（组网格）+ 组视图 + 活动 EditorPane portal */
export type EditorPartGridProps = {
	/** i18n */
	t: TFunction;
	/** grid 布局 API */
	grid: UseGridLayoutApi;
	/** 分组服务 API */
	groupsApi: EditorGroupsCoreApi;
	/** tab 对象池（按 id 查记录渲染标签） */
	openTabs: EditorTab[];
	/** 活动组内容（EditorPane 实例，portal 到活动组容器；null 不挂载） */
	editorPane: ReactNode;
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
	/** 默认拆分方向（命中矩阵参数） */
	sideBySideDirection?: 'right' | 'down';
	/** 标签显示模式（multiple/single/none） */
	showTabs?: 'multiple' | 'single' | 'none';
	/** 脏标签高亮 */
	highlightModifiedTabs?: boolean;
	/** 标签尺寸策略（fit/shrink/fixed） */
	tabSizing?: 'fit' | 'shrink' | 'fixed';
	/** 空组菜单动作（拆分方向/关闭组） */
	onEmptyGroupAction?: (
		groupId: string,
		action: 'splitUp' | 'splitDown' | 'splitLeft' | 'splitRight' | 'closeGroup'
	) => void;
	/** 非活动组内容预览节点（按组渲染；拆分后两窗口同显当前文件，模型共享实时同步） */
	renderGroupPreview?: (groupId: string, activeTabId: string | null) => ReactNode;
	/** 点击组内任意位置激活该组（组焦点语义，由上层注入分组服务 activateGroup） */
	onActivateGroup?: (groupId: string) => void;
};

/** 编辑器分组网格 zone 根组件 */
export const EditorPartGrid = memo(function EditorPartGrid({
	grid,
	groupsApi,
	openTabs,
	editorPane,
	singletonOverlay,
	onSelectTab,
	onCloseTab,
	onCloseEmptyGroup,
	onContextAction,
	onDropIntoGroup,
	sideBySideDirection = 'right',
	showTabs = 'multiple',
	highlightModifiedTabs = false,
	tabSizing = 'fit',
	onEmptyGroupAction,
	renderGroupPreview,
	onActivateGroup,
}: EditorPartGridProps) {
	// 活动组内容容器（portal 挂载点）
	const [activeContentEl, setActiveContentEl] = useState<HTMLDivElement | null>(null);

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
					const tabs = (group?.tabIds ?? [])
						.map((id) => openTabs.find((tab) => tab.id === id))
						.filter((tab): tab is EditorTab => tab != null)
						// 组内预览/固定状态映射到池记录视图（池记录本体由 glue 同步）
						.map((tab) => ({
							...tab,
							pinned: pinnedSet.includes(tab.id) || undefined,
							preview: previewId === tab.id || undefined,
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
							sideBySideDirection={sideBySideDirection}
							showTabs={showTabs}
							highlightModifiedTabs={highlightModifiedTabs}
							tabSizing={tabSizing}
							onEmptyGroupAction={onEmptyGroupAction}
							onActivateGroup={onActivateGroup}
							preview={
								!isActiveGroup && renderGroupPreview
									? renderGroupPreview(leaf.id, group?.activeTabId ?? null)
									: undefined
							}
							contentRef={isActiveGroup ? setActiveContentEl : () => undefined}
						/>
					);
				}}
				onResize={grid.resizeChildren}
			/>
			{/* 活动组内容：EditorPane portal 到活动组容器（单 pane 架构） */}
			{activeContentEl != null && editorPane != null
				? createPortal(editorPane, activeContentEl)
				: null}
			{/* 单例中心视图覆盖（plan/team 工作流） */}
			{singletonOverlay != null ? (
				<div className="ref-editor-part-singleton">{singletonOverlay}</div>
			) : null}
		</div>
	);
});

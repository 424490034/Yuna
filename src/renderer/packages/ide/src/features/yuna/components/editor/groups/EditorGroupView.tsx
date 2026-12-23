import { useCallback, useState, type ReactNode } from 'react';
import { EditorTabsControl } from './EditorTabsControl';
import type { EditorTabInteractionProps } from './EditorTabsControl';
import type { EditorTabContextAction } from './EditorTabContextMenu';
import { EditorDropOverlay } from './EditorDropOverlay';
import { EditorGroupEmptyLayer } from './EditorGroupEmptyLayer';
import { createGroupDropEventHandlers } from './groupDropEvents';
import { useEditorGroupDrag } from '../../../hooks/useEditorGroupDrag';
import { useGroupSelectionCapture } from './useGroupSelectionCapture';
import type { DropZone } from '../useEditorDropTarget';
import type { EditorTab } from '../../../../../../../agent-chat/src/components/editor/EditorTabBar';

/** 空组交互动作（拆分方向/关闭组；双击新建由上层 glue 落命令） */
export type EditorGroupViewProps = {
	/** 组 id（grid 叶 id） */
	groupId: string;
	/** 是否活动组 */
	isActiveGroup: boolean;
	/** 组内标签（tab 池记录引用） */
	tabs: EditorTab[];
	/** 本组活动标签 id */
	activeTabId: string | null;
	/** 激活组内标签回调（含组焦点切换） */
	onSelectTab: (groupId: string, tabId: string) => void;
	/** 关闭组内标签回调 */
	onCloseTab: (groupId: string, tabId: string) => void;
	/** 关闭空组回调（组数下限 1 时不显示） */
	onCloseEmptyGroup?: (groupId: string) => void;
	/** 右键菜单动作分发（透传标签条） */
	onContextAction?: (groupId: string, tabId: string, action: EditorTabContextAction['id']) => void;
	/** 跨组拖放动作（zone/center 由命中矩阵判定；copy 由修饰键决定） */
	onDropIntoGroup?: (
		sourceGroupId: string,
		tabId: string,
		targetGroupId: string,
		zone: DropZone,
		copy: boolean
	) => void;
	/** 操作系统文件/文件夹拖入本组（文件=原地打开，文件夹=打开为工作区） */
	onDropExternalFiles?: (
		targetGroupId: string,
		zone: DropZone,
		dropped: { files: File[]; directories: File[] }
	) => void;
	/** 资源管理器树拖出本组（uri-list 承载 file:// URI；上层换算归属根后开档） */
	onDropExplorerDragOut?: (targetGroupId: string, zone: DropZone, absPaths: string[]) => void;
	/** 「已打开的编辑器」行拖出本组（uri-list 承载 file:// URI，投放时解析为绝对路径） */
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
	/** fixed 模式标签最小宽度（px） */
	tabSizingFixedMinWidth?: number;
	/** fixed 模式标签最大宽度（px） */
	tabSizingFixedMaxWidth?: number;
	/** 内容容器引用上报（历史 portal 挂载点；每组常驻面板架构下可不传） */
	contentRef?: (el: HTMLDivElement | null) => void;
	/** 空组菜单动作分发（拆分方向/关闭组；由上层 glue 落命令） */
	onEmptyGroupAction?: (groupId: string, action: 'splitUp' | 'splitDown' | 'splitLeft' | 'splitRight' | 'closeGroup') => void;
	/** 空组双击新建回调（空容器双击语义，由上层 glue 落新建文件命令） */
	onEmptyGroupDoubleClick?: (groupId: string) => void;
	/** 空组中键关闭回调（空容器中键语义；缺省回落 onCloseEmptyGroup） */
	onEmptyGroupMiddleClick?: (groupId: string) => void;
	/** 本组常驻编辑器面板（每组一个实例：组切换零迁移，各组显示各自活动 tab） */
	editorPane?: ReactNode;
	/** 标题动作栏（标签条右侧：diff 导航/拆分/更多菜单） */
	titleActions?: ReactNode;
	/** 点击组内任意位置激活该组（内容区/标签条空白区 mousedown 均切活动组） */
	onActivateGroup?: (groupId: string) => void;
	/** 拆分开关（splitOnDragAndDrop 设置；true=边缘拖出可拆分） */
	enableSplitting?: boolean;
	/** Ctrl/Cmd 切换标签选中态（多选模型接线；缺省无多选） */
	onToggleSelection?: (groupId: string, tabId: string) => void;
	/** Shift 范围选（anchor 自动回落活动 tab；缺省无多选） */
	onRangeSelection?: (groupId: string, tabId: string) => void;
	/** 无修饰键 mouseup 清除多选（官方 MOUSE_UP 语义） */
	onMouseUpClearSelection?: (groupId: string) => void;
	/** tab 单元交互装配面（双击 pin/Close Others/滚轮/悬停切换/badge/设置/空白区动作） */
	tabInteractions?: EditorTabInteractionProps;
};

/** 编辑器组视图（组间失活降一档亮度；拖拽 overlay + 空组交互全集） */
export function EditorGroupView({
	groupId,
	isActiveGroup,
	tabs,
	activeTabId,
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
	tabSizingFixedMinWidth = 50,
	tabSizingFixedMaxWidth = 160,
	onEmptyGroupAction,
	onEmptyGroupDoubleClick,
	onEmptyGroupMiddleClick,
	editorPane,
	titleActions,
	onActivateGroup,
	contentRef,
	enableSplitting = true,
	onToggleSelection,
	onRangeSelection,
	onMouseUpClearSelection,
	tabInteractions,
}: EditorGroupViewProps) {
	// 空组右键菜单状态（坐标，null 隐藏；菜单渲染归 EmptyLayer）
	const [emptyMenu, setEmptyMenu] = useState<{ x: number; y: number } | null>(null);

	/** 拖拽命中 → overlay 状态投影（dragleave/300ms 兜底清理由 hook 双保险） */
	const { dragOverState, onDragOver, onDragLeave, onDragEnd } = useEditorGroupDrag({
		preferSplitVertically: sideBySideDirection === 'right',
		enableSplitting,
		onDropResolved: () => undefined,
	});

	// info 拖放事件工厂装配（来源分流/zone 判定/overlay 清理接线）
	const { onDragOver: handleDragOver, onDrop: handleDrop } = createGroupDropEventHandlers({
		groupId,
		sideBySideDirection,
		onOverlayDragOver: onDragOver,
		onOverlayDispose: onDragEnd,
		onDropIntoGroup,
		onDropExternalFiles,
		onDropExplorerDragOut,
		onDropOpenEditorsDragOut,
	});

	/** 组容器 dragleave：离组隐藏 overlay */
	const handleDragLeave = useCallback(
		(e: React.DragEvent) => {
			if (dragOverState != null) onDragLeave(e);
		},
		[dragOverState, onDragLeave]
	);

	// 悬停 overlay 顶部偏移（有 tabs 且 multiple 模式时不覆盖标签条，官方 overlay offset 同语义）
	const overlayOffset = tabs.length > 0 && showTabs === 'multiple' ? 35 : 0;
	// 空组判定（双击新建/中键关闭仅对空容器生效）
	const isEmpty = tabs.length === 0;

	// info 多选修饰键捕获（Ctrl 切换/Shift 范围选/无修饰 mouseup 清除；拆分 hook 注入）
	const selectionCapture = useGroupSelectionCapture({
		groupId,
		onToggleSelection,
		onRangeSelection,
		onMouseUpClearSelection,
	});
	return (
		<div
			className={`ref-editor-group ${isActiveGroup ? 'is-active' : 'is-inactive'}`}
			data-group-id={groupId}
			// info 组焦点语义：按下任意位置即激活所在组（内容区/标签条空白/空态），后续打开文件落此组
			// info 编辑器焦点类激活（Tab 键导航）：非点击路径的组激活补充
			onFocus={() => onActivateGroup?.(groupId)}
			onMouseDown={() => onActivateGroup?.(groupId)}
			// 空组双击新建（官方空容器 dblclick 语义；标签区双击归域 C tab 单元）
			onDoubleClick={(e) => {
				if (!isEmpty || !onEmptyGroupDoubleClick) return;
				e.preventDefault();
				e.stopPropagation();
				onEmptyGroupDoubleClick(groupId);
			}}
			// 空组中键关闭（组数下限 1 由上层服务保证）
			onAuxClick={(e) => {
				if (!isEmpty || e.button !== 1) return;
				e.preventDefault();
				e.stopPropagation();
				const closer = onEmptyGroupMiddleClick ?? onCloseEmptyGroup;
				closer?.(groupId);
			}}
			// 空组右键菜单开启（菜单渲染归 EmptyLayer；此处仅捕获坐标经容器级状态）
			onContextMenu={(e) => {
				if (isEmpty && onEmptyGroupAction) {
					e.preventDefault();
					setEmptyMenu({ x: e.clientX, y: e.clientY });
				}
			}}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
			onDragEnd={onDragEnd}
			// 多选修饰键拦截（捕获阶段；Ctrl 切换/Shift 范围选/无修饰 mouseup 清除）
			onMouseDownCapture={selectionCapture.onMouseDownCapture}
			onMouseUpCapture={selectionCapture.onMouseUpCapture}
		>
			<EditorTabsControl
				groupId={groupId}
				tabs={tabs}
				activeTabId={activeTabId}
				onSelect={onSelectTab}
				onClose={onCloseTab}
				onContextAction={onContextAction}
				showTabs={showTabs}
				highlightModifiedTabs={highlightModifiedTabs}
				tabSizing={tabSizing}
				pinnedTabSizing={pinnedTabSizing}
				tabSizingFixedMinWidth={tabSizingFixedMinWidth}
				tabSizingFixedMaxWidth={tabSizingFixedMaxWidth}
				titleActions={titleActions}
				{...tabInteractions}
			/>
			<div ref={contentRef} className="ref-editor-group-content">
				{editorPane}
			</div>
			{isEmpty ? (
				<EditorGroupEmptyLayer
					groupId={groupId}
					isActiveGroup={isActiveGroup}
					menu={emptyMenu}
					onCloseMenu={() => setEmptyMenu(null)}
					onEmptyGroupAction={onEmptyGroupAction}
					onCloseEmptyGroup={onCloseEmptyGroup}
				/>
			) : null}
			{/* 拖拽投放方位高亮（半区/全区 + dashed outline，明暗双主题令牌） */}
			<EditorDropOverlay
				region={dragOverState?.region ?? null}
				mergeOnly={dragOverState?.mergeOnly ?? false}
				offsetTop={overlayOffset}
			/>
		</div>
	);
}

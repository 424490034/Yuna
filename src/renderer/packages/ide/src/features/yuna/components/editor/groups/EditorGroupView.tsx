import { useState, type ReactNode } from 'react';
import { EditorTabsControl } from './EditorTabsControl';
import type { EditorTabContextAction } from './EditorTabContextMenu';
import { EmptyEditorGroupContext } from './EmptyEditorGroupContext';
import { computeDropZone, DROP_MIME, parseDropPayload, type DropZone } from '../useEditorDropTarget';
import { collectExternalDropEntries, splitExternalDropEntries } from '../../../utils/editorExternalDrop';
import {
	isExplorerDragOutDrag,
	isExternalFilesDrag,
	parseFileUriList,
	URI_LIST_MIME,
} from '../../../utils/explorerDropImport';
import type { EditorTab } from '../EditorTabBar';
import { useI18nOptional } from '../../../i18n/I18nContext';
import { isOpenEditorsDragOutDrag } from '../../../explorer/openEditorsDrag';

/** 编辑器组容器：标签条 + 内容挂载点（活动组 portal 目标）+ 空态水印 + active/inactive 样式 */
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
	/**
	 * 操作系统文件/文件夹拖入本组（文件=原地打开进编辑器，文件夹=打开为工作区）。
	 * 条目在 drop 事件内物化为 File[] 后上抛：dataTransfer 只在事件期间有效。
	 */
	onDropExternalFiles?: (
		targetGroupId: string,
		zone: DropZone,
		dropped: { files: File[]; directories: File[] }
	) => void;
	/**
	 * 资源管理器树拖出本组（uri-list 承载 file:// URI；上层换算归属根后开档）。
	 * 语义为打开而非导入复制：命中分区边缘=新建组承载，中部=并入本组。
	 */
	onDropExplorerDragOut?: (targetGroupId: string, zone: DropZone, absPaths: string[]) => void;
	/**
	 * 「已打开的编辑器」行拖出本组（uri-list 承载 file:// URI，投放时解析为绝对路径）。
	 * 语义为在本组打开：不新建组，也不复制文件。
	 */
	onDropOpenEditorsDragOut?: (uris: string[], targetGroupId: string) => void;
	/** 默认拆分方向（命中矩阵参数） */
	sideBySideDirection?: 'right' | 'down';
	/** 标签显示模式（multiple/single/none） */
	showTabs?: 'multiple' | 'single' | 'none';
	/** 脏标签高亮 */
	highlightModifiedTabs?: boolean;
	/** 标签尺寸策略（fit/shrink/fixed） */
	tabSizing?: 'fit' | 'shrink' | 'fixed';
	/** fixed 模式标签最小宽度（px） */
	tabSizingFixedMinWidth?: number;
	/** fixed 模式标签最大宽度（px） */
	tabSizingFixedMaxWidth?: number;
	/** 内容容器引用上报（历史 portal 挂载点；每组常驻面板架构下可不传） */
	contentRef?: (el: HTMLDivElement | null) => void;
	/** 空组菜单动作分发（拆分方向/关闭组；由上层 glue 落命令） */
	onEmptyGroupAction?: (groupId: string, action: 'splitUp' | 'splitDown' | 'splitLeft' | 'splitRight' | 'closeGroup') => void;
	/** 本组常驻编辑器面板（每组一个实例：组切换零迁移，各组显示各自活动 tab） */
	editorPane?: ReactNode;
	/** 标题动作栏（标签条右侧：diff 导航/拆分/更多菜单） */
	titleActions?: ReactNode;
	/** 点击组内任意位置激活该组（内容区/标签条空白区 mousedown 均切活动组） */
	onActivateGroup?: (groupId: string) => void;
};

/** 编辑器组视图（组间失活降一档亮度，视觉基线 ui-design.md §2） */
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
	tabSizingFixedMinWidth = 50,
	tabSizingFixedMaxWidth = 160,
	onEmptyGroupAction,
	editorPane,
	titleActions,
	onActivateGroup,
	contentRef,
}: EditorGroupViewProps) {
	// 空组右键菜单状态（坐标，null 隐藏）
	const [emptyMenu, setEmptyMenu] = useState<{ x: number; y: number } | null>(null);
	// i18n（Provider 外回退英文）
	const i18n = useI18nOptional();
	return (
		<div
			className={`ref-editor-group ${isActiveGroup ? 'is-active' : 'is-inactive'}`}
			data-group-id={groupId}
			// info 组焦点语义：按下任意位置即激活所在组（内容区/标签条空白/空态），后续打开文件落此组
			// info 编辑器焦点类激活（Tab 键导航）：非点击路径的组激活补充
			onFocus={() => onActivateGroup?.(groupId)}
			onMouseDown={() => onActivateGroup?.(groupId)}
			// 空组右键菜单（拆分/关闭组）
			onContextMenu={(e) => {
				if (tabs.length > 0 || !onEmptyGroupAction) return;
				e.preventDefault();
				setEmptyMenu({ x: e.clientX, y: e.clientY });
			}}
			// 拖放：操作系统文件投放优先于跨组标签拖放；内容区命中分区（边缘拆分/中部并入）
			onDragOver={(e) => {
				// info 树拖出（uri-list + 来源标记，无 Files）：复制语义开档，先于 Files 判定（条目类型不同源）
				if (onDropExplorerDragOut && isExplorerDragOutDrag(Array.from(e.dataTransfer.types))) {
					e.preventDefault();
					e.dataTransfer.dropEffect = 'copy';
					return;
				}
				// info 已打开编辑器行拖出：复制语义在本组打开（无 uri-list 时投放由 drop 忽略；
				// info 无论是否已接线回调都阻止默认，避免 uri-list 触发浏览器导航）
				if (isOpenEditorsDragOutDrag(Array.from(e.dataTransfer.types))) {
					e.preventDefault();
					e.dataTransfer.dropEffect = onDropOpenEditorsDragOut ? 'copy' : 'none';
					return;
				}
				// info 仓外文件拖入：复制语义（编辑器原地打开，不移动源文件）；
				// info 含 Files 即一律 preventDefault，避免 Electron 按浏览器默认行为导航到 file://
				if (Array.from(e.dataTransfer.types).includes('Files')) {
					e.preventDefault();
					e.dataTransfer.dropEffect = onDropExternalFiles ? 'copy' : 'none';
					return;
				}
				if (!onDropIntoGroup || !e.dataTransfer.types.includes(DROP_MIME)) return;
				e.preventDefault();
				e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
			}}
			onDrop={(e) => {
				// info 命中分区同时决定仓外文件的落点：边缘=新建同向组承载，中部=并入本组
				const rect = e.currentTarget.getBoundingClientRect();
				const zone = computeDropZone(
					{ x: e.clientX - rect.left, y: e.clientY - rect.top },
					{ width: rect.width, height: rect.height },
					sideBySideDirection,
					e.altKey
				);
				// info 树拖出开档：按 uri-list 批次上抛（数据必须在 drop 事件内读取，事件外 dataTransfer 失效）
				if (onDropExplorerDragOut && isExplorerDragOutDrag(Array.from(e.dataTransfer.types))) {
					const absPaths = parseFileUriList(e.dataTransfer.getData(URI_LIST_MIME));
					if (absPaths.length === 0) return;
					e.preventDefault();
					e.stopPropagation();
					onDropExplorerDragOut(groupId, zone, absPaths);
					return;
				}
				// info 已打开编辑器行拖出开档：uri-list → 绝对路径批次上抛（缺失/未接线时仅吞掉投放）
				if (isOpenEditorsDragOutDrag(Array.from(e.dataTransfer.types))) {
					const uris = parseFileUriList(e.dataTransfer.getData(URI_LIST_MIME));
					e.preventDefault();
					e.stopPropagation();
					if (onDropOpenEditorsDragOut && uris.length > 0) {
						onDropOpenEditorsDragOut(uris, groupId);
					}
					return;
				}
				if (onDropExternalFiles && isExternalFilesDrag(Array.from(e.dataTransfer.types))) {
					// info 条目必须在 drop 事件内物化：dataTransfer 只在事件期间有效
					const dropped = splitExternalDropEntries(collectExternalDropEntries(e.dataTransfer));
					if (dropped.files.length === 0 && dropped.directories.length === 0) return;
					e.preventDefault();
					e.stopPropagation();
					onDropExternalFiles(groupId, zone, dropped);
					return;
				}
				if (!onDropIntoGroup) return;
				const raw = e.dataTransfer.getData(DROP_MIME);
				const payload = raw ? parseDropPayload(raw) : null;
				if (!payload) return;
				e.preventDefault();
				e.stopPropagation();
				onDropIntoGroup(payload.groupId, payload.tabId, groupId, zone, e.ctrlKey);
			}}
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
				tabSizingFixedMinWidth={tabSizingFixedMinWidth}
				tabSizingFixedMaxWidth={tabSizingFixedMaxWidth}
				titleActions={titleActions}
			/>
			<div ref={contentRef} className="ref-editor-group-content">
				{editorPane}
			</div>
			{tabs.length === 0 ? (
				<div className="ref-editor-group-empty">
					<div className="ref-editor-group-empty-card">
						{onCloseEmptyGroup && !isActiveGroup ? (
							<button
								type="button"
								className="ref-editor-group-empty-close"
								aria-label={i18n?.t('editor.closeGroupAria') ?? 'Close group'}
								onClick={() => onCloseEmptyGroup(groupId)}
							>
								<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
									<path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
								</svg>
							</button>
						) : null}
					</div>
				</div>
			) : null}
			{emptyMenu ? (
				<EmptyEditorGroupContext
					x={emptyMenu.x}
					y={emptyMenu.y}
					onClose={() => setEmptyMenu(null)}
					onAction={(action) => {
						setEmptyMenu(null);
						onEmptyGroupAction?.(groupId, action);
					}}
				/>
			) : null}
		</div>
	);
}

import { useCallback, useEffect, useState } from 'react';
import { FileTypeIcon } from '../../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { useAppShellGitFiles } from '../../../../../../../agent-chat/src/components/shell/appShellContexts';
import { DROP_MIME, encodeDropPayload } from '../useEditorDropTarget';
import type { EditorTab } from '../../../../../../../agent-chat/src/components/editor/EditorTabBar';
import { useI18nOptional } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { computeTabInsertEdge } from '../../../utils/tabInsertEdge';
import { resolveTabGitClass, TabDiagnosticBadge, type TabMarkerLike } from '../tabs/tabDecorations';

/** 关闭钮动作（脏态圆点/关闭钮/Close Others 互斥） */
export type TabActionKind = 'close' | 'closeOthers' | 'dirty';

/** 标签插入指示（相邻竖线；父级 dragover 状态提升时由容器下发） */
export type TabInsertIndicator = {
	/** 是否显示指示（isTarget=true 才渲染竖线类） */
	isTarget: boolean;
	/** drop-target 边位语义（直接渲染为 is-drop-* 类） */
	edge: string;
};

/** 单个编辑器标签 props */
export type EditorTabItemProps = {
	/** 标签数据（tab 池记录） */
	tab: EditorTab;
	/** 是否为本组活动标签 */
	isActive: boolean;
	/** 所属组 id */
	groupId: string;
	/** 组内 tab 序号（showTabIndex 前缀用） */
	tabIndex: number;
	/** 是否显示序号前缀（showTabIndex 设置） */
	showTabIndex?: boolean;
	/** 本 tab 模型 uri 串（badge 聚合键；空=不显示角标） */
	modelUri?: string;
	/** 工作区 markers（与问题面板同口径数据引用） */
	markers?: readonly TabMarkerLike[];
	/** 激活标签回调 */
	onSelect: (groupId: string, tabId: string) => void;
	/** 关闭标签回调 */
	onClose: (groupId: string, tabId: string) => void;
	/** 双击回调（未 pin=pin；已 pin 按设置 off 无副作用） */
	onDoubleClick?: (groupId: string, tabId: string, isPinned: boolean) => void;
	/** Alt+点击关闭钮=Close Others 回调 */
	onCloseOthers?: (groupId: string, tabId: string) => void;
	/** 标签右键回调（菜单坐标与目标由父级状态持有） */
	onContextMenu?: (groupId: string, tabId: string, x: number, y: number) => void;
	/** 拖放动作分发（组内重排 index / 跨组目标组与分区；由父级决定具体命令） */
	onDropAction?: (
		sourceGroupId: string,
		tabId: string,
		targetGroupId: string,
		opts: { toIndex?: number; zone?: 'left' | 'right' | 'up' | 'down' | 'center'; copy: boolean }
	) => void;
	/** 脏标签着色高亮（highlightModifiedTabs 设置，默认关） */
	highlightModified?: boolean;
	/** 拖拽悬停自动激活计时驱动（1.5s 阈值由父级 hook 计时） */
	onDragHoverActivate?: (groupId: string, tabId: string) => void;
	/** dragover 时上报本 tab 命中（父级状态提升算插入边；rect 供前半/后半判定） */
	onDragOverTab?: (groupId: string, tabId: string, clientX: number, rect: { left: number; width: number }) => void;
	/** 拖拽离开本 tab（清除 dragover） */
	onDragLeaveTab?: (groupId: string, tabId: string) => void;
	/** 插入指示（父级按 dragover 状态计算下发） */
	insertIndicator?: TabInsertIndicator;
	/** 钉住区末位标记（sticky 集合末成员右侧渲染分界线） */
	isLastSticky?: boolean;
};

/** 编辑器标签单项（组内） */
export function EditorTabItem({
	tab,
	isActive,
	groupId,
	tabIndex,
	showTabIndex = false,
	modelUri,
	markers,
	onSelect,
	onClose,
	onDoubleClick,
	onCloseOthers,
	onContextMenu,
	onDropAction,
	highlightModified = false,
	onDragHoverActivate,
	onDragOverTab,
	onDragLeaveTab,
	insertIndicator,
	isLastSticky = false,
}: EditorTabItemProps) {
	// 主项目 tab 的 git 状态着色
	const { gitPathStatus } = useAppShellGitFiles();
	// i18n（Provider 外回退英文）
	const i18n = useI18nOptional();
	// Alt 悬停态（Alt 按住 + 本 tab 悬停 → 关闭钮变 Close Others）
	const [altHover, setAltHover] = useState(false);
	// 本 tab 悬停态（脏点 hover 切回关闭钮判定）
	const [hovered, setHovered] = useState(false);
	// 标签展示名（preview 加 (preview) 后缀提示）
	const basename = tab.filePath.split(/[\\/]/).pop() ?? tab.filePath;
	const label = tab.preview ? `${basename} (preview)` : basename;
	// 序号前缀（showTabIndex 设置，`N: ` 格式）
	const indexPrefix = showTabIndex ? `${tabIndex + 1}: ` : null;
	// git 着色类
	const gitClass = resolveTabGitClass(tab, gitPathStatus);
	// 关闭钮位语义：Alt 悬停=Close Others；脏=圆点（hover 变 ×）；否则 ×
	const actionKind: TabActionKind = altHover ? 'closeOthers' : tab.dirty ? 'dirty' : 'close';
	// 圆点显示：脏且非 hover（hover 时圆点切换回关闭钮；Alt 悬停恒出 Close Others）
	const showDot = actionKind === 'dirty' && !hovered && !altHover;
	// 关闭钮显示：hover 语义 + active 常显（脏态 hover 切回 ×）
	const showClose =
		actionKind === 'closeOthers' || actionKind === 'close' || (actionKind === 'dirty' && hovered);

	// Alt 修饰键全局监听（悬停中按下/释放即时切换钮语义）
	useEffect(() => {
		if (!hovered) {
			setAltHover(false);
			return undefined;
		}
		const syncAlt = (e: KeyboardEvent): void => {
			setAltHover(e.altKey);
		};
		window.addEventListener('keydown', syncAlt, true);
		window.addEventListener('keyup', syncAlt, true);
		return () => {
			window.removeEventListener('keydown', syncAlt, true);
			window.removeEventListener('keyup', syncAlt, true);
		};
	}, [hovered]);

	// 关闭钮按下：Close Others / 关闭；脏态圆点点击不关闭
	const handleActionMouseDown = useCallback(
		(e: React.MouseEvent) => {
			if (e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			if (actionKind === 'closeOthers') {
				onCloseOthers?.(groupId, tab.id);
			} else if (actionKind === 'close' || (actionKind === 'dirty' && hovered)) {
				onClose(groupId, tab.id);
			}
		},
		[actionKind, groupId, hovered, onClose, onCloseOthers, tab.id]
	);

	// 拖拽 dragover：上报命中与几何（父级算插入边）+ 悬停自动激活计时驱动
	const handleDragOver = useCallback(
		(e: React.DragEvent) => {
			if (!e.dataTransfer.types.includes(DROP_MIME)) return;
			e.preventDefault();
			e.dataTransfer.dropEffect = 'move';
			const rect = e.currentTarget.getBoundingClientRect();
			onDragOverTab?.(groupId, tab.id, e.clientX, { left: rect.left, width: rect.width });
			onDragHoverActivate?.(groupId, tab.id);
		},
		[groupId, onDragHoverActivate, onDragOverTab, tab.id]
	);

	// 拖拽释放：按前半/后半计算插入位并分发（前半=目标位，后半=目标位后）
	const handleDrop = useCallback(
		(e: React.DragEvent) => {
			const raw = e.dataTransfer.getData(DROP_MIME);
			if (!raw || !onDropAction) return;
			e.preventDefault();
			e.stopPropagation();
			const rect = e.currentTarget.getBoundingClientRect();
			const side = computeTabInsertEdge(e.clientX, rect);
			const toIndex = side === 'left' ? tabIndex : tabIndex + 1;
			onDropAction(groupId, tab.id, groupId, { toIndex, copy: e.ctrlKey });
		},
		[groupId, onDropAction, tabIndex, tab.id]
	);

	// 悬停标题（preview 后缀 + 完整路径）
	const hoverTitle = tab.preview ? `${tab.filePath} (preview)` : tab.filePath;

	return (
		<div
			className={`ref-tab-item ${isActive ? 'is-active' : ''} ${tab.dirty ? 'is-dirty' : ''} ${
				highlightModified && tab.dirty ? 'is-dirty-highlight' : ''
			} ${tab.preview ? 'is-preview' : ''} ${tab.pinned ? 'is-pinned' : ''} ${
				tab.sticky ? 'is-sticky' : ''
			} ${tab.selected ? 'is-selected' : ''} ${isLastSticky ? 'is-last-sticky' : ''} ${
				insertIndicator?.isTarget ? `is-drop-${insertIndicator.edge}` : ''
			}`}
			draggable
			// 标签身份标记（多选捕获/事件调试定位依赖此属性命中标签 slot）
			data-tab-id={tab.id}
			onDragStart={(e) => {
				// 拖拽载荷：源组 + tab id（供跨组判定）；Ctrl/Alt 由 drop 侧事件读取
				e.dataTransfer.setData(DROP_MIME, encodeDropPayload(groupId, tab.id));
				e.dataTransfer.effectAllowed = 'copyMove';
			}}
			onDragOver={handleDragOver}
			onDragLeave={() => onDragLeaveTab?.(groupId, tab.id)}
			onDrop={handleDrop}
		>
			<div
				role="tab"
				aria-selected={isActive}
				aria-label={indexPrefix ? `${indexPrefix}${label}` : label}
				className="ref-tab-main"
				tabIndex={0}
				title={hoverTitle}
				onClick={() => onSelect(groupId, tab.id)}
				onDoubleClick={() => onDoubleClick?.(groupId, tab.id, tab.pinned === true)}
				onMouseEnter={() => setHovered(true)}
				onMouseLeave={() => {
					setHovered(false);
					setAltHover(false);
				}}
				onKeyDown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						onSelect(groupId, tab.id);
					}
				}}
				// 中键直接关闭标签（编辑器惯例）
				onAuxClick={(e) => {
					if (e.button !== 1) return;
					e.preventDefault();
					e.stopPropagation();
					onClose(groupId, tab.id);
				}}
				// 右键弹出标签菜单（坐标随事件）
				onContextMenu={(e) => {
					if (!onContextMenu) return;
					e.preventDefault();
					onContextMenu(groupId, tab.id, e.clientX, e.clientY);
				}}
			>
				<span className="ref-tab-icon">
					<FileTypeIcon fileName={basename} isDirectory={false} />
				</span>
				<span className={`ref-tab-label${gitClass}`}>
					{indexPrefix ? <span className="ref-tab-index">{indexPrefix}</span> : null}
					{label}
				</span>
				<TabDiagnosticBadge
					modelUri={modelUri}
					markers={markers}
					ariaError={i18n?.t('problems.errors') ?? 'errors'}
					ariaWarning={i18n?.t('problems.warnings') ?? 'warnings'}
				/>
			</div>
			{showDot ? (
				<span className="ref-tab-dot-slot" aria-label={i18n?.t('editor.unsavedAria') ?? 'unsaved'}>
					<span className="ref-tab-dot" aria-hidden />
				</span>
			) : null}
			<button
				type="button"
				className={`ref-tab-close${showClose ? '' : ' is-hidden'}`}
				onMouseDown={handleActionMouseDown}
				onClick={(e) => {
					e.preventDefault();
					e.stopPropagation();
				}}
				aria-label={
					actionKind === 'closeOthers'
						? i18n?.t('editor.tabMenu.closeOthers') ?? 'Close Others'
						: i18n?.t('editor.closeTabAria', { file: basename }) ?? `Close ${basename}`
				}
			>
				<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
					<path d="M8 8.707l3.646 3.647.708-.708L8.707 8l3.647-3.646-.708-.708L8 7.293 4.354 3.646l-.708.708L7.293 8l-3.647 3.646.708.708L8 8.707z" />
				</svg>
			</button>
		</div>
	);
}

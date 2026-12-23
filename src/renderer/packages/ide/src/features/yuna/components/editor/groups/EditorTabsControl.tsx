import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { EditorTabItem } from './EditorTabItem';
import { EditorTabContextMenu } from './EditorTabContextMenu';
import type { EditorTabContextAction } from './EditorTabContextMenu';
import type { EditorTab } from '../../../../../../../agent-chat/src/components/editor/EditorTabBar';
import { computeInsertEdgeOf, isTabsBarBlankArea, wheelDirection, type DragOverState } from '../tabs/tabBarState';
import type { TabMarkerLike } from '../tabs/tabDecorations';
import { EditorTabsOverflowButton } from '../tabs/EditorTabsOverflowButton';

/** 组标签条 props */
export type EditorTabsControlProps = {
	/** 所属组 id */
	groupId: string;
	/** 组内标签（tab 池记录引用） */
	tabs: EditorTab[];
	/** 本组活动标签 id */
	activeTabId: string | null;
	/** 激活标签回调 */
	onSelect: (groupId: string, tabId: string) => void;
	/** 关闭标签回调 */
	onClose: (groupId: string, tabId: string) => void;
	/** 双击标签回调（未 pin=pin；父级接线 groupsApi.pinTab） */
	onDoubleClickTab?: (groupId: string, tabId: string, isPinned: boolean) => void;
	/** Close Others（Alt 悬停钮点击） */
	onCloseOthers?: (groupId: string, tabId: string) => void;
	/** 右键菜单动作分发（由上层 glue 实现具体命令） */
	onContextAction?: (groupId: string, tabId: string, action: EditorTabContextAction['id']) => void;
	/** 标签显示模式（multiple/single/none；缺省 multiple） */
	showTabs?: 'multiple' | 'single' | 'none';
	/** 脏标签高亮（默认关） */
	highlightModifiedTabs?: boolean;
	/** 标签尺寸策略（fit/shrink/fixed，容器 data 属性驱动 CSS） */
	tabSizing?: 'fit' | 'shrink' | 'fixed';
	/** 固定标签尺寸策略（normal/compact/shrink；sticky 渲染由域 B 样式消费，容器 data 属性透传） */
	pinnedTabSizing?: 'normal' | 'compact' | 'shrink';
	/** fixed 模式标签最小宽度（px） */
	tabSizingFixedMinWidth?: number;
	/** fixed 模式标签最大宽度（px） */
	tabSizingFixedMaxWidth?: number;
	/** 标题动作栏（组标题行右侧；无标签时独立成行渲染）；序号前缀/多行换行（showTabIndex/wrapTabs 设置） */
	titleActions?: ReactNode;
	showTabIndex?: boolean;
	wrapTabs?: boolean;
	/** tab 模型 uri 解析（badge 聚合键；返回空则无角标）与工作区 markers（badge 数据源，同口径问题面板） */
	resolveTabModelUri?: (tab: EditorTab) => string | null;
	markers?: readonly TabMarkerLike[];
	/** 滚轮切换判定回调（父级 hook 节流；direction=滚动方向，shiftKey=修饰键；返回是否已消费切换） */
	onWheelSwitch?: (direction: 1 | -1, shiftKey: boolean) => boolean;
	onDragHoverActivate?: (tabId: string) => void;
	notifyDragHover?: (tabId: string) => void;
	/** 标签栏空白双击（新建文件）与空白右键（标签栏菜单坐标上报） */
	onBlankDoubleClick?: (groupId: string) => void;
	onBlankContextMenu?: (groupId: string, x: number, y: number) => void;
};

/** 标签交互面向组视图/网格层透传的可选 props 子集（上层统一装配一次） */
export type EditorTabInteractionProps = Pick<
	EditorTabsControlProps,
	| 'onDoubleClickTab'
	| 'onCloseOthers'
	| 'showTabIndex'
	| 'wrapTabs'
	| 'resolveTabModelUri'
	| 'markers'
	| 'onWheelSwitch'
	| 'onDragHoverActivate'
	| 'notifyDragHover'
	| 'onBlankDoubleClick'
	| 'onBlankContextMenu'
>;

/** 编辑器组标签条控件 */
export function EditorTabsControl({
	groupId,
	tabs,
	activeTabId,
	onSelect,
	onClose,
	onDoubleClickTab,
	onCloseOthers,
	onContextAction,
	showTabs = 'multiple',
	highlightModifiedTabs = false,
	tabSizing = 'fit',
	pinnedTabSizing = 'normal',
	tabSizingFixedMinWidth = 50,
	tabSizingFixedMaxWidth = 160,
	titleActions,
	showTabIndex = false,
	wrapTabs = false,
	resolveTabModelUri,
	markers,
	onWheelSwitch,
	onDragHoverActivate,
	notifyDragHover,
	onBlankDoubleClick,
	onBlankContextMenu,
}: EditorTabsControlProps) {
	// 右键菜单状态：目标 tab + 屏幕坐标（null 隐藏）
	const [menu, setMenu] = useState<{ tab: EditorTab; x: number; y: number } | null>(null);
	// 拖拽 dragover 目标（tab id + 光标 + 几何；本容器状态提升渲染相邻竖线）
	const [dragOver, setDragOver] = useState<DragOverState | null>(null);
	// 溢出滚动容器引用（滚轮横滚 + 溢出判定）
	const scrollRef = useRef<HTMLDivElement | null>(null);
	// 溢出状态（scrollWidth > clientWidth 时显示下拉入口）
	const [overflowed, setOverflowed] = useState(false);

	/** 滚轮：切换判定回调优先（节流在父级 hook），未消费时退回横滚兜底 */
	const onWheel = useCallback(
		(e: React.WheelEvent) => {
			if (onWheelSwitch && onWheelSwitch(wheelDirection(e.deltaX, e.deltaY), e.shiftKey)) {
				e.preventDefault();
				return;
			}
			const el = scrollRef.current;
			if (el && e.deltaY !== 0) {
				el.scrollLeft += e.deltaY;
				e.preventDefault();
			}
		},
		[onWheelSwitch]
	);

	/** 渲染后同步溢出状态（scrollWidth 变化驱动） */
	const syncOverflow = useCallback(() => {
		const el = scrollRef.current;
		if (el) {
			setOverflowed(el.scrollWidth > el.clientWidth + 1);
		}
	}, []);

	// fixed 模式宽度设置注入为 CSS 变量（动态值只能通过自定义属性下发）
	const tabsStyle = useMemo(
		() =>
			({
				'--ref-tab-fixed-min-width': `${tabSizingFixedMinWidth}px`,
				'--ref-tab-fixed-max-width': `${tabSizingFixedMaxWidth}px`,
			}) as CSSProperties,
		[tabSizingFixedMinWidth, tabSizingFixedMaxWidth]
	);

	// 标签 id 串：标签增删/替换时重建尺寸观察目标
	const tabIds = useMemo(() => tabs.map((tab) => tab.id), [tabs]);
	const tabIdsKey = useMemo(() => tabIds.join('|'), [tabIds]);

	// 钉住区末位 tab id（可见集合中最后一个 sticky；渲染右分界线）
	const lastStickyId = useMemo(() => {
		const lastSticky = [...tabs].reverse().find((t2) => t2.sticky === true);
		return lastSticky?.id ?? null;
	}, [tabs]);

	// 容器与标签尺寸变化时同步溢出状态（窗口缩放、组拆分、标签增删均能及时出现下拉入口）
	useEffect(() => {
		const el = scrollRef.current;
		if (!el) {
			return undefined;
		}
		syncOverflow();
		// 测试环境（jsdom）无 ResizeObserver 时仅保留初次同步
		if (typeof ResizeObserver === 'undefined') {
			return undefined;
		}
		const observer = new ResizeObserver(() => syncOverflow());
		observer.observe(el);
		Array.from(el.children).forEach((child) => observer.observe(child));
		return () => observer.disconnect();
	}, [syncOverflow, tabIdsKey]);

	// none 模式或无标签时不渲染标签区（有标题动作栏时仅渲染动作行，靠右显示）
	if (showTabs === 'none' || tabs.length === 0) {
		if (!titleActions) {
			return null;
		}
		return (
			<div
				className={`ref-tab-bar ref-editor-group-tabs ref-editor-group-tabs--actions-only${wrapTabs ? ' is-wrap' : ''}`}
				data-tab-sizing={tabSizing}
				data-pinned-tab-sizing={pinnedTabSizing}
				style={tabsStyle}
			>
				{titleActions}
			</div>
		);
	}
	// single 模式仅渲染活动标签
	const visibleTabs = showTabs === 'single' && activeTabId ? tabs.filter((t2) => t2.id === activeTabId) : tabs;

	// 标签栏空白公共判定（双击/右键共用）
	const blankHit = (e: React.MouseEvent): boolean => isTabsBarBlankArea(e.target, e.currentTarget);

	return (
		<div
			className={`ref-tab-bar ref-editor-group-tabs${wrapTabs ? ' is-wrap' : ''}`}
			role="tablist"
			data-tab-sizing={tabSizing}
			data-pinned-tab-sizing={pinnedTabSizing}
			style={tabsStyle}
			// 标签栏空白双击=新建文件（tab 上双击不冒泡到空白判定）
			onDoubleClick={(e) => {
				if (blankHit(e)) {
					onBlankDoubleClick?.(groupId);
				}
			}}
			// 标签栏空白右键=标签栏菜单
			onContextMenu={(e) => {
				if (blankHit(e)) {
					e.preventDefault();
					onBlankContextMenu?.(groupId, e.clientX, e.clientY);
				}
			}}
			// 拖放结束清 dragover
			onDrop={() => setDragOver(null)}
			// 滚动容器层拖出时清 dragover（容器自身 leave 由 tab 项维护）
			onDragLeave={(e) => {
				if (e.target === e.currentTarget) {
					setDragOver(null);
				}
			}}
		>
			<div ref={scrollRef} className="ref-editor-group-tabs-scroll" onWheel={onWheel} onScroll={syncOverflow}>
				{visibleTabs.map((tab, idx) => {
					// 本 tab 的拖拽插入边（dragover 状态提升合成）
					const edge = computeInsertEdgeOf(dragOver, tab.id, tabIds);
					return (
						<EditorTabItem
							key={tab.id}
							tab={tab}
							groupId={groupId}
							tabIndex={idx}
							showTabIndex={showTabIndex}
							modelUri={resolveTabModelUri?.(tab) ?? undefined}
							markers={markers}
							isActive={tab.id === activeTabId}
							highlightModified={highlightModifiedTabs}
							insertIndicator={edge ? { isTarget: true, edge } : undefined}
							isLastSticky={lastStickyId === tab.id}
							onSelect={onSelect}
							onClose={onClose}
							onDoubleClick={onDoubleClickTab}
							onCloseOthers={onCloseOthers}
							onDragHoverActivate={notifyDragHover ? (_g, tabId) => onDragHoverActivate?.(tabId) : undefined}
							onDragOverTab={(_g, tabId, clientX, rect) => setDragOver({ tabId, clientX, rect })}
							onDragLeaveTab={() => setDragOver(null)}
							onContextMenu={(g, tabId, x, y) => {
								const target = tabs.find((t2) => t2.id === tabId);
								if (target) {
									setMenu({ tab: target, x, y });
								}
							}}
						/>
					);
				})}
			</div>
			{overflowed ? (
				<EditorTabsOverflowButton
					onClick={(anchor) => {
						const last = tabs[tabs.length - 1];
						if (last) {
							setMenu({ tab: last, x: anchor.left, y: anchor.bottom });
						}
					}}
				/>
			) : null}
			{titleActions}
			{menu ? (
				<EditorTabContextMenu
					x={menu.x}
					y={menu.y}
					tab={menu.tab}
					onClose={() => setMenu(null)}
					onAction={(action, tab) => {
						onContextAction?.(groupId, tab.id, action);
					}}
				/>
			) : null}
		</div>
	);
}

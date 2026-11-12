import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { EditorTabItem } from './EditorTabItem';
import { EditorTabContextMenu } from './EditorTabContextMenu';
import type { EditorTabContextAction } from './EditorTabContextMenu';
import type { EditorTab } from '../EditorTabBar';
import { useI18nOptional } from '../../../i18n/I18nContext';

/** 组标签条：视觉复刻现有 ref-tab-bar；右键菜单（Close 系/拆分/复制路径/保持打开） */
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
	/** 右键菜单动作分发（由上层 glue 实现具体命令） */
	onContextAction?: (groupId: string, tabId: string, action: EditorTabContextAction['id']) => void;
	/** 标签显示模式（multiple/single/none；缺省 multiple） */
	showTabs?: 'multiple' | 'single' | 'none';
	/** 脏标签高亮（默认关） */
	highlightModifiedTabs?: boolean;
	/** 标签尺寸策略（fit/shrink/fixed，容器 data 属性驱动 CSS） */
	tabSizing?: 'fit' | 'shrink' | 'fixed';
	/** fixed 模式标签最小宽度（px，设置项 tabSizingFixedMinWidth） */
	tabSizingFixedMinWidth?: number;
	/** fixed 模式标签最大宽度（px，设置项 tabSizingFixedMaxWidth） */
	tabSizingFixedMaxWidth?: number;
	/** 标题动作栏（组标题行右侧：diff 导航/拆分/更多菜单；无标签时独立成行渲染） */
	titleActions?: ReactNode;
};

/** 编辑器组标签条控件 */
export function EditorTabsControl({
	groupId,
	tabs,
	activeTabId,
	onSelect,
	onClose,
	onContextAction,
	showTabs = 'multiple',
	highlightModifiedTabs = false,
	tabSizing = 'fit',
	tabSizingFixedMinWidth = 50,
	tabSizingFixedMaxWidth = 160,
	titleActions,
}: EditorTabsControlProps) {
	// 右键菜单状态：目标 tab + 屏幕坐标（null 隐藏）
	const [menu, setMenu] = useState<{ tab: EditorTab; x: number; y: number } | null>(null);
	// i18n（Provider 外回退中文）
	const i18n = useI18nOptional();
	// 溢出滚动容器引用（滚轮横滚 + 溢出判定）
	const scrollRef = useRef<HTMLDivElement | null>(null);
	// 溢出状态（scrollWidth > clientWidth 时显示下拉入口）
	const [overflowed, setOverflowed] = useState(false);

	/** 滚轮纵滚转横滚（标签条内自然滚动方向） */
	const onWheel = useCallback((e: React.WheelEvent) => {
		const el = scrollRef.current;
		if (!el) return;
		if (e.deltaY !== 0) {
			el.scrollLeft += e.deltaY;
			e.preventDefault();
		}
	}, []);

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
	const tabIdsKey = useMemo(() => tabs.map((tab) => tab.id).join('|'), [tabs]);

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
				className="ref-tab-bar ref-editor-group-tabs ref-editor-group-tabs--actions-only"
				data-tab-sizing={tabSizing}
				style={tabsStyle}
			>
				{titleActions}
			</div>
		);
	}
	// single 模式仅渲染活动标签
	const visibleTabs = showTabs === 'single' && activeTabId ? tabs.filter((t2) => t2.id === activeTabId) : tabs;

	return (
		<div
			className="ref-tab-bar ref-editor-group-tabs"
			role="tablist"
			data-tab-sizing={tabSizing}
			style={tabsStyle}
		>
			<div
				ref={scrollRef}
				className="ref-editor-group-tabs-scroll"
				onWheel={onWheel}
				onScroll={syncOverflow}
			>
				{visibleTabs.map((tab) => (
					<EditorTabItem
						key={tab.id}
						tab={tab}
						groupId={groupId}
						isActive={tab.id === activeTabId}
						highlightModified={highlightModifiedTabs}
						onSelect={(g, t) => {
							onSelect(g, t);
							// 激活后滚动到可见区
							requestAnimationFrame(syncOverflow);
						}}
						onClose={onClose}
						onContextMenu={(g, tabId, x, y) => {
							const target = tabs.find((t2) => t2.id === tabId);
							if (target) {
								setMenu({ tab: target, x, y });
							}
						}}
					/>
				))}
			</div>
			{overflowed ? (
				<div className="ref-editor-group-tabs-overflow">
					<button
						type="button"
						className="ref-editor-group-tabs-overflow-btn"
						title={i18n?.t('editor.moreTabsAria') ?? '更多标签'}
						aria-label={i18n?.t('editor.moreTabsAria') ?? '更多标签'}
						onClick={(e) => {
							const rect = e.currentTarget.getBoundingClientRect();
							const last = tabs[tabs.length - 1];
							if (last) {
								setMenu({ tab: last, x: rect.left, y: rect.bottom });
							}
						}}
					>
						<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
							<circle cx="3" cy="8" r="1.4" />
							<circle cx="8" cy="8" r="1.4" />
							<circle cx="13" cy="8" r="1.4" />
						</svg>
					</button>
				</div>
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

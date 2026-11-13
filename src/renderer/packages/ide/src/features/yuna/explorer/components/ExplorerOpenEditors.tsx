/**
 * ExplorerOpenEditors — 资源管理器顶部「已打开的编辑器」分节：
 * 展示当前打开的标签（行渲染见 ExplorerOpenEditorsRow），点击激活、悬停关闭单标签、中键关闭；
 * 分节头提供排序轮换与「保存全部 / 关闭全部」，行仅在编辑器顺序模式下支持拖拽重排与拖出开档。
 */

import { memo, useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import type { EditorTab } from '../../components/editor/EditorTabBar';
import {
	countDirtyTabs,
	firstDirtyTabId,
	openEditorsTabName,
	pickSavableTabs,
	sortTabsForOpenEditors,
	type OpenEditorsDropPosition,
} from '../openEditorsCore';
import { nextOpenEditorsSortOrder, useOpenEditorsSortPrefs } from '../openEditorsPrefs';
import { useOpenEditorsDrag } from '../useOpenEditorsDrag';
import { ExplorerOpenEditorsHeader } from './ExplorerOpenEditorsHeader';
import { ExplorerOpenEditorsRow } from './ExplorerOpenEditorsRow';

/** 分节容器（与工作区分节视觉一致，边框走主题令牌） */
const Section = styled.section`
	display: flex;
	flex-direction: column;
	flex-shrink: 0;
`;

/** 空态提示 */
const EmptyHint = styled.div`
	padding: 2px 8px 6px 20px;
	font-size: var(--void-font-size-sm, 12px);
	color: var(--void-fg-3);
`;

/** 取路径所在目录 */
function dirNameOf(path: string): string {
	const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
	segs.pop();
	return segs.join('/');
}

/** 组件 props */
export type ExplorerOpenEditorsProps = {
	/** 当前打开标签（渲染数据源） */
	tabs: EditorTab[];
	/** 活动标签 id */
	activeTabId: string | null;
	/** 点击行激活标签 */
	onActivate: (tabId: string) => void;
	/** 关闭标签 */
	onClose: (tabId: string) => void;
	/** 关闭全部标签（逐个走既有关闭链） */
	onCloseAll: (tabIds: readonly string[]) => void;
	/** 保存全部标签（仅保存待保存集合） */
	onSaveAll: (tabs: readonly EditorTab[]) => Promise<void> | void;
	/** 组内拖拽重排（来源 tab 落到目标 tab 前/后） */
	onReorder: (fromTabId: string, toTabId: string, position: OpenEditorsDropPosition) => void;
	/** 保存全部进行中（按钮 loading / 禁用） */
	saving?: boolean;
	/**
	 * 标签文件绝对路径解析（拖出到编辑器区开档的 uri-list 数据源）。
	 * 上层未提供时仅写来源标记 MIME，编辑器区识别到拖出但无路径可开。
	 */
	resolveTabAbsPath?: (tab: EditorTab) => string | null;
};

/**
 * 已打开的编辑器分节。
 * @param p 标签数据与激活/关闭/保存/重排回调
 */
export const ExplorerOpenEditors = memo(function ExplorerOpenEditors(p: ExplorerOpenEditorsProps) {
	const { t } = useI18n();
	/** 分节展开态（本地状态；默认展开，与编辑器资源管理器一致） */
	const [expanded, setExpanded] = useState(true);
	/** 排序模式偏好（模块级 store，跨实例共享） */
	const { sortOrder, setSortOrder } = useOpenEditorsSortPrefs();
	/** 解构回调（保持 useCallback 依赖数组精确） */
	const { onClose, onCloseAll, onSaveAll, onReorder, saving, onActivate, resolveTabAbsPath } = p;
	/** 按当前排序模式排列的标签（重排仅编辑器顺序模式可用） */
	const sortedTabs = useMemo(() => sortTabsForOpenEditors(p.tabs, sortOrder), [p.tabs, sortOrder]);
	/** 是否允许行拖拽（其余排序模式下顺序由排序决定，禁用重排） */
	const dragEnabled = sortOrder === 'editorOrder';
	/** tab id 序列（拖拽重排计算输入，按渲染顺序） */
	const tabIdList = useMemo(() => sortedTabs.map((tab) => tab.id), [sortedTabs]);
	/** 待保存标签集合（保存全部数据源 + 按钮启用判定） */
	const savableTabs = useMemo(() => pickSavableTabs(p.tabs), [p.tabs]);
	/** 未保存标签计数（分节头徽标数据源） */
	const dirtyCount = useMemo(() => countDirtyTabs(p.tabs), [p.tabs]);
	/** 标签行数据（名称/目录预计算，避免渲染期重复拆分） */
	const rows = useMemo(
		() =>
			sortedTabs.map((tab) => ({
				tab,
				name: openEditorsTabName(tab),
				dir: dirNameOf(tab.filePath),
			})),
		[sortedTabs],
	);
	/** 来源 tab 绝对路径解析（按 tab id 查记录后交上层换算） */
	const resolveAbsPath = useCallback(
		(tabId: string) => {
			if (!resolveTabAbsPath) {
				return null;
			}
			const tab = p.tabs.find((item) => item.id === tabId);
			return tab ? resolveTabAbsPath(tab) : null;
		},
		[resolveTabAbsPath, p.tabs],
	);
	/** 行拖拽编排（指示线状态 + 行级 drag 回调 + 拖出开档载荷） */
	const drag = useOpenEditorsDrag({ tabIds: tabIdList, onReorder, enabled: dragEnabled, resolveAbsPath });
	/** 切换分节折叠 */
	const toggleExpanded = useCallback(() => setExpanded((v) => !v), []);
	/** 关闭全部：逐个走既有关闭链（dirty 项由关闭链弹确认） */
	const handleCloseAll = useCallback(() => {
		onCloseAll(tabIdList);
	}, [onCloseAll, tabIdList]);
	/** 保存全部：交由挂载层批量落盘（保存期间按钮禁用） */
	const handleSaveAll = useCallback(() => {
		void onSaveAll(savableTabs);
	}, [onSaveAll, savableTabs]);
	/** 循环切换排序模式并持久化 */
	const handleCycleSort = useCallback(() => {
		setSortOrder(nextOpenEditorsSortOrder(sortOrder));
	}, [setSortOrder, sortOrder]);
	/** 点击未保存徽标：激活排序后列表中的首个脏标签（与行展示顺序一致） */
	const handleActivateFirstDirty = useCallback(() => {
		const firstId = firstDirtyTabId(sortedTabs);
		if (firstId) {
			onActivate(firstId);
		}
	}, [onActivate, sortedTabs]);
	/** 行关闭回调（绑行数据，供 Row 组件 memo 复用） */
	const handleRowClose = useCallback((tabId: string) => onClose(tabId), [onClose]);
	/** 行激活回调（绑行数据，供 Row 组件 memo 复用） */
	const handleRowActivate = useCallback((tabId: string) => onActivate(tabId), [onActivate]);
	return (
		<Section aria-label={t('explorer.openEditorsSection')}>
			<ExplorerOpenEditorsHeader
				expanded={expanded}
				dirtyCount={dirtyCount}
				sortOrder={sortOrder}
				saving={saving}
				canSaveAll={savableTabs.length > 0}
				onToggle={toggleExpanded}
				onActivateFirstDirty={handleActivateFirstDirty}
				onCycleSort={handleCycleSort}
				onSaveAll={handleSaveAll}
				onCloseAll={handleCloseAll}
			/>
			{expanded ? (
				rows.length === 0 ? (
					<EmptyHint>{t('explorer.openEditorsEmpty')}</EmptyHint>
				) : (
					rows.map((row) => (
						<ExplorerOpenEditorsRow
							key={row.tab.id}
							row={row}
							active={row.tab.id === p.activeTabId}
							dragEnabled={dragEnabled}
							onClose={handleRowClose}
							onActivate={handleRowActivate}
							drag={drag}
						/>
					))
				)
			) : null}
		</Section>
	);
});

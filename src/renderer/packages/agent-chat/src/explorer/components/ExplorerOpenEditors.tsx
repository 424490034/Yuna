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
	buildOpenEditorsRows,
	countDirtyTabs,
	firstDirtyTabId,
	isOpenEditorsReorderEnabled,
	pickSavableTabs,
	type OpenEditorsDropPosition,
	type OpenEditorsGroup,
} from '../openEditorsCore';
import { nextOpenEditorsSortOrder, useOpenEditorsSortPrefs } from '../openEditorsPrefs';
import type { OpenEditorsExternalDropPayload } from '../openEditorsDrag';
import { useOpenEditorsDrag } from '../useOpenEditorsDrag';
import { ExplorerOpenEditorsGroupHeader } from './ExplorerOpenEditorsGroupHeader';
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
	/**
	 * 编辑器分组数据（缺省或仅一组时保持平铺；多组时按组渲染组头）。
	 * tabIds 为组内标签 id，未归组的标签追加在末尾。
	 */
	groups?: readonly OpenEditorsGroup[];
	/** 保存组（组头悬停动作；缺省不渲染） */
	onSaveGroup?: (groupId: string) => void;
	/** 关闭组（组头悬停动作；缺省不渲染） */
	onCloseGroup?: (groupId: string) => void;
	/** 固定预览态标签（行内固定按钮；缺省不渲染固定按钮） */
	onUnpin?: (tabId: string) => void;
	/** 外部文件拖入（缺省仅阻止默认，不开档） */
	onDropExternal?: (payload: OpenEditorsExternalDropPayload) => void;
	/** OS 文件绝对路径兜底解析（uri-list 缺失时用；缺省忽略文件项） */
	resolveDroppedFilePath?: (file: File) => string | null;
	/** 正在保存的组 id（组头保存按钮 loading；null=无） */
	savingGroupId?: string | null;
	/** 正在关闭的组 id（组头关闭按钮 loading；null=无） */
	closingGroupId?: string | null;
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
	const {
		onClose,
		onCloseAll,
		onSaveAll,
		onReorder,
		saving,
		onActivate,
		resolveTabAbsPath,
		onUnpin,
		onDropExternal,
		onSaveGroup,
		onCloseGroup,
		resolveDroppedFilePath,
		savingGroupId,
		closingGroupId,
	} = p;
	/** 是否允许内部拖拽重排（分组视图与非编辑器顺序模式均禁用） */
	const reorderEnabled = isOpenEditorsReorderEnabled(sortOrder, p.groups);
	/** 待保存标签集合（保存全部数据源 + 按钮启用判定） */
	const savableTabs = useMemo(() => pickSavableTabs(p.tabs), [p.tabs]);
	/** 未保存标签计数（分节头徽标数据源） */
	const dirtyCount = useMemo(() => countDirtyTabs(p.tabs), [p.tabs]);
	/** 渲染行数据（唯一排序源：行模型直接输出最终顺序；分组视图含组头行） */
	const rows = useMemo(
		() => buildOpenEditorsRows({ tabs: p.tabs, groups: p.groups, sortOrder }),
		[p.tabs, p.groups, sortOrder],
	);
	/** 渲染顺序标签序列（从行模型派生，保证拖拽下标与脏标签激活与展示顺序一致） */
	const orderedTabs = useMemo(
		() => rows.flatMap((row) => (row.kind === 'tab' ? [row.tab] : [])),
		[rows],
	);
	/** tab id 序列（拖拽重排计算输入，按渲染顺序） */
	const tabIdList = useMemo(() => orderedTabs.map((tab) => tab.id), [orderedTabs]);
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
	/** 行拖拽编排（内部重排门禁与拖出开档分离；指示线状态 + 行级 drag 回调） */
	const drag = useOpenEditorsDrag({
		tabIds: tabIdList,
		onReorder,
		reorderEnabled,
		resolveAbsPath,
		onDropExternal,
		resolveDroppedFilePath,
	});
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
	/** 点击未保存徽标：激活渲染顺序中的首个脏标签（与行展示顺序一致） */
	const handleActivateFirstDirty = useCallback(() => {
		const firstId = firstDirtyTabId(orderedTabs);
		if (firstId) {
			onActivate(firstId);
		}
	}, [onActivate, orderedTabs]);
	/** 行关闭回调（绑行数据，供 Row 组件 memo 复用） */
	const handleRowClose = useCallback((tabId: string) => onClose(tabId), [onClose]);
	/** 行激活回调（绑行数据，供 Row 组件 memo 复用） */
	const handleRowActivate = useCallback((tabId: string) => onActivate(tabId), [onActivate]);
	/** 组保存回调（缺省时不传，组头据此隐藏动作） */
	const handleGroupSave = useCallback((groupId: string) => onSaveGroup?.(groupId), [onSaveGroup]);
	/** 组关闭回调（缺省时不传，组头据此隐藏动作） */
	const handleGroupClose = useCallback((groupId: string) => onCloseGroup?.(groupId), [onCloseGroup]);
	/** 行固定回调（缺省时不传，行内不渲染固定按钮） */
	const handleRowUnpin = useCallback((tabId: string) => onUnpin?.(tabId), [onUnpin]);
	/** 组保存动作（仅上层提供回调时下发） */
	const saveGroupAction = onSaveGroup ? handleGroupSave : undefined;
	/** 组关闭动作（仅上层提供回调时下发） */
	const closeGroupAction = onCloseGroup ? handleGroupClose : undefined;
	/** 行固定动作（仅上层提供回调时下发） */
	const unpinAction = onUnpin ? handleRowUnpin : undefined;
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
					rows.map((row) =>
						row.kind === 'group' ? (
							<ExplorerOpenEditorsGroupHeader
								key={`group:${row.groupId}`}
								groupId={row.groupId}
								label={row.label}
								saving={savingGroupId === row.groupId}
								closing={closingGroupId === row.groupId}
								onSaveGroup={saveGroupAction}
								onCloseGroup={closeGroupAction}
							/>
						) : (
							<ExplorerOpenEditorsRow
								key={row.groupId ? `${row.groupId}:${row.tab.id}` : row.tab.id}
								row={row}
								groupId={row.groupId ?? undefined}
								active={row.tab.id === p.activeTabId}
								dragEnabled
								onUnpin={unpinAction}
								onClose={handleRowClose}
								onActivate={handleRowActivate}
								drag={drag}
							/>
						)
					)
				)
			) : null}
		</Section>
	);
});

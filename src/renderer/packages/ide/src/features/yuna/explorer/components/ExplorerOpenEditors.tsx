/**
 * ExplorerOpenEditors — 资源管理器顶部「已打开的编辑器」分节：
 * 展示当前打开的标签（行渲染见 ExplorerOpenEditorsRow），点击激活、悬停关闭单标签；
 * 分节头动作区提供「保存全部 / 关闭全部」（保存期间 loading），行支持拖拽重排（组内）。
 */

import { memo, useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { ExplorerCodicon, CodiconCode } from '../ExplorerCodicon';
import type { EditorTab } from '../../components/editor/EditorTabBar';
import { pickSavableTabs, type OpenEditorsDropPosition } from '../openEditorsCore';
import { useOpenEditorsDrag } from '../useOpenEditorsDrag';
import { ExplorerOpenEditorsRow } from './ExplorerOpenEditorsRow';

/** 分节容器（与工作区分节视觉一致，边框走主题令牌） */
const Section = styled.section`
	display: flex;
	flex-direction: column;
	flex-shrink: 0;
`;

/** 分节标题行（22px，可点击折叠） */
const SectionHeader = styled.button`
	display: flex;
	align-items: center;
	width: 100%;
	height: 22px;
	padding: 0 8px 0 4px;
	border: none;
	background: transparent;
	color: var(--void-fg-2);
	font-size: 11px;
	font-weight: 600;
	text-transform: uppercase;
	cursor: pointer;
	text-align: left;
	&:hover {
		color: var(--void-fg-1);
	}
`;

/** 标题文本（占满剩余宽度） */
const HeaderTitle = styled.span`
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
`;

/** 分节头动作区（悬停标题行时浮现） */
const HeaderActions = styled.span`
	display: none;
	align-items: center;
	gap: 2px;
	${SectionHeader}:hover & {
		display: inline-flex;
	}
`;

/** 分节头动作按钮（18px，与树行关闭钮同规格） */
const HeaderActionButton = styled.button`
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 18px;
	height: 18px;
	padding: 0;
	border: none;
	border-radius: 4px;
	background: transparent;
	color: var(--void-fg-2);
	cursor: pointer;
	&:hover:not(:disabled) {
		background: var(--void-bg-3);
		color: var(--void-fg-0);
	}
	&:disabled {
		color: var(--void-fg-3);
		cursor: default;
	}
`;

/** 空态提示 */
const EmptyHint = styled.div`
	padding: 2px 8px 6px 20px;
	font-size: 12px;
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
};

/** 取路径最后一段 */
function baseNameOf(path: string): string {
	const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
	return segs[segs.length - 1] ?? path;
}

/** 取路径所在目录 */
function dirNameOf(path: string): string {
	const segs = path.replace(/\\/g, '/').split('/').filter(Boolean);
	segs.pop();
	return segs.join('/');
}

/**
 * 已打开的编辑器分节。
 * @param p 标签数据与激活/关闭/保存/重排回调
 */
export const ExplorerOpenEditors = memo(function ExplorerOpenEditors(p: ExplorerOpenEditorsProps) {
	const { t } = useI18n();
	/** 分节展开态（本地状态；默认展开，与编辑器资源管理器一致） */
	const [expanded, setExpanded] = useState(true);
	/** 解构回调（保持 useCallback 依赖数组精确） */
	const { onClose, onCloseAll, onSaveAll, onReorder, saving, onActivate } = p;
	/** tab id 序列（拖拽重排计算输入，按渲染顺序） */
	const tabIdList = useMemo(() => p.tabs.map((tab) => tab.id), [p.tabs]);
	/** 待保存标签集合（保存全部数据源 + 按钮启用判定） */
	const savableTabs = useMemo(() => pickSavableTabs(p.tabs), [p.tabs]);
	/** 标签行数据（名称/目录预计算，避免渲染期重复拆分） */
	const rows = useMemo(
		() =>
			p.tabs.map((tab) => ({
				tab,
				name: tab.displayName ?? baseNameOf(tab.filePath),
				dir: dirNameOf(tab.filePath),
			})),
		[p.tabs],
	);
	/** 行拖拽编排（指示线状态 + 行级 drag 回调） */
	const drag = useOpenEditorsDrag({ tabIds: tabIdList, onReorder });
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
	/** 行关闭回调（绑行数据，供 Row 组件 memo 复用） */
	const handleRowClose = useCallback((tabId: string) => onClose(tabId), [onClose]);
	/** 行激活回调（绑行数据，供 Row 组件 memo 复用） */
	const handleRowActivate = useCallback((tabId: string) => onActivate(tabId), [onActivate]);
	return (
		<Section aria-label={t('explorer.openEditorsSection')}>
			<SectionHeader type="button" onClick={toggleExpanded} aria-expanded={expanded}>
				<ExplorerCodicon code={expanded ? CodiconCode.chevronDown : CodiconCode.chevronRight} />
				<HeaderTitle>{t('explorer.openEditorsSection')}</HeaderTitle>
				<HeaderActions>
					<HeaderActionButton
						type="button"
						title={t('explorer.openEditorsSaveAll')}
						aria-label={t('explorer.openEditorsSaveAll')}
						disabled={savableTabs.length === 0 || saving === true}
						onClick={handleSaveAll}
					>
						<ExplorerCodicon code={CodiconCode.saveAll} />
					</HeaderActionButton>
					<HeaderActionButton
						type="button"
						title={t('explorer.openEditorsCloseAll')}
						aria-label={t('explorer.openEditorsCloseAll')}
						disabled={saving === true}
						onClick={handleCloseAll}
					>
						<ExplorerCodicon code={CodiconCode.closeAll} />
					</HeaderActionButton>
				</HeaderActions>
			</SectionHeader>
			{expanded ? (
				rows.length === 0 ? (
					<EmptyHint>{t('explorer.openEditorsEmpty')}</EmptyHint>
				) : (
					rows.map((row) => (
						<ExplorerOpenEditorsRow
							key={row.tab.id}
							row={row}
							active={row.tab.id === p.activeTabId}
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

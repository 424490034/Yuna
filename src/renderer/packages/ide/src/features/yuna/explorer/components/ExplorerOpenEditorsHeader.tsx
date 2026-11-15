/**
 * ExplorerOpenEditorsHeader — 「已打开的编辑器」分节头：
 * 折叠开关 + 未保存聚合徽标（点击激活首个未保存标签）+ 动作区（排序轮换 / 保存全部 / 关闭全部）。
 */

import { memo } from 'react';
import styled, { keyframes } from 'styled-components';
import { useI18n } from '../../i18n';
import { ExplorerCodicon, CodiconCode } from '../ExplorerCodicon';
import type { OpenEditorsSortOrder } from '../openEditorsCore';
import { OPEN_EDITORS_SORT_LABEL_KEYS } from '../openEditorsPrefs';

/** 分节标题行（22px 高，容器本身不再是按钮，便于内嵌徽标与动作按钮） */
const SectionHeader = styled.div`
	display: flex;
	align-items: center;
	height: 22px;
	padding: 0 8px 0 4px;
	color: var(--void-fg-2);
	&:hover {
		color: var(--void-fg-1);
	}
`;

/** 折叠开关（占满剩余宽度，标题文本随主题令牌） */
const HeaderToggle = styled.button`
	display: flex;
	flex: 1;
	align-items: center;
	min-width: 0;
	height: 22px;
	padding: 0;
	border: none;
	background: transparent;
	color: inherit;
	font-size: var(--void-font-size-xs, 11px);
	font-weight: 600;
	text-transform: uppercase;
	cursor: pointer;
	text-align: left;
`;

/** 标题文本（超长省略） */
const HeaderTitle = styled.span`
	flex: 1;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
`;

/** 未保存聚合徽标（点击激活首个脏标签） */
const DirtyBadge = styled.button`
	display: inline-flex;
	align-items: center;
	height: 16px;
	margin-left: 4px;
	padding: 0 6px;
	border: none;
	border-radius: var(--void-radius-xs, 2px);
	background: var(--void-accent-soft);
	color: var(--void-fg-2);
	font-size: var(--void-font-size-xs, 11px);
	font-weight: 600;
	white-space: nowrap;
	cursor: pointer;
	&:hover {
		color: var(--void-fg-0);
	}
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

/** 保存中旋转动画（主题令牌驱动，跟随明暗主题） */
const saveSpin = keyframes`
	from { transform: rotate(0deg); }
	to { transform: rotate(360deg); }
`;

/** 保存中旋转指示器（替换保存图标，保持按钮禁用） */
export const SaveSpinner = styled.span`
	display: inline-block;
	width: 12px;
	height: 12px;
	border: 1px solid var(--void-border-soft);
	border-top-color: var(--void-fg-1);
	border-radius: 50%;
	animation: ${saveSpin} 0.8s linear infinite;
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

/** 分节头组件 props */
export type ExplorerOpenEditorsHeaderProps = {
	/** 分节是否展开 */
	expanded: boolean;
	/** 未保存标签数（0 时不渲染徽标） */
	dirtyCount: number;
	/** 当前排序模式（决定排序按钮标题） */
	sortOrder: OpenEditorsSortOrder;
	/** 是否保存全部进行中（动作按钮禁用） */
	saving?: boolean;
	/** 是否存在可保存标签（保存全部按钮启用判定） */
	canSaveAll: boolean;
	/** 切换折叠 */
	onToggle: () => void;
	/** 激活首个未保存标签 */
	onActivateFirstDirty: () => void;
	/** 循环切换排序模式 */
	onCycleSort: () => void;
	/** 保存全部 */
	onSaveAll: () => void;
	/** 关闭全部 */
	onCloseAll: () => void;
};

/**
 * 分节头渲染。
 * @param p 折叠态、徽标计数、排序模式与动作回调
 */
export const ExplorerOpenEditorsHeader = memo(function ExplorerOpenEditorsHeader(p: ExplorerOpenEditorsHeaderProps) {
	const { t } = useI18n();
	/** 当前排序模式标题文案 */
	const sortLabel = t(OPEN_EDITORS_SORT_LABEL_KEYS[p.sortOrder]);
	/** 保存全部是否进行中（按钮禁用与提示文案同步） */
	const saving = p.saving === true;
	/** 保存全部按钮标题（进行中提示正在保存） */
	const saveAllLabel = t(saving ? 'explorer.openEditorsSaving' : 'explorer.openEditorsSaveAll');
	return (
		<SectionHeader>
			<HeaderToggle type="button" onClick={p.onToggle} aria-expanded={p.expanded}>
				<ExplorerCodicon code={p.expanded ? CodiconCode.chevronDown : CodiconCode.chevronRight} />
				<HeaderTitle>{t('explorer.openEditorsSection')}</HeaderTitle>
			</HeaderToggle>
			{p.dirtyCount > 0 ? (
				<DirtyBadge
					type="button"
					title={t('explorer.openEditorsUnsaved', { count: p.dirtyCount })}
					aria-label={t('explorer.openEditorsUnsaved', { count: p.dirtyCount })}
					onClick={p.onActivateFirstDirty}
				>
					{t('explorer.openEditorsUnsaved', { count: p.dirtyCount })}
				</DirtyBadge>
			) : null}
			<HeaderActions>
				<HeaderActionButton type="button" title={sortLabel} aria-label={sortLabel} onClick={p.onCycleSort}>
					<ExplorerCodicon code={CodiconCode.sortPrecedence} />
				</HeaderActionButton>
				<HeaderActionButton
					type="button"
					title={saveAllLabel}
					aria-label={saveAllLabel}
					aria-busy={saving}
					disabled={!p.canSaveAll || saving}
					onClick={p.onSaveAll}
				>
					{saving ? <SaveSpinner aria-hidden="true" /> : <ExplorerCodicon code={CodiconCode.saveAll} />}
				</HeaderActionButton>
				<HeaderActionButton
					type="button"
					title={t('explorer.openEditorsCloseAll')}
					aria-label={t('explorer.openEditorsCloseAll')}
					disabled={p.saving === true}
					onClick={p.onCloseAll}
				>
					<ExplorerCodicon code={CodiconCode.closeAll} />
				</HeaderActionButton>
			</HeaderActions>
		</SectionHeader>
	);
});

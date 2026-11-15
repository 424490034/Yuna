/**
 * ExplorerOpenEditorsGroupHeader — 多分组视图下的组头行：
 * 组名（11px/600/大写）+ 悬停动作（保存组 / 关闭组），动作回调缺省时不渲染。
 */

import { memo, useCallback } from 'react';
import styled from 'styled-components';
import { useI18n } from '../../i18n';
import { ExplorerCodicon, CodiconCode } from '../ExplorerCodicon';
import { SaveSpinner } from './ExplorerOpenEditorsHeader';

/** 组头行（与标签行同高，缩进与标签名一致） */
const GroupRow = styled.div`
	display: flex;
	align-items: center;
	height: 22px;
	padding: 0 8px 0 20px;
	color: var(--void-fg-3);
	&:hover {
		color: var(--void-fg-2);
	}
`;

/** 组名（超长省略，视觉与分节头一致） */
const GroupTitle = styled.span`
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-size: var(--void-font-size-xs, 11px);
	font-weight: 600;
	text-transform: uppercase;
`;

/** 组头动作区（悬停或聚焦时浮现） */
const GroupActions = styled.span`
	display: none;
	align-items: center;
	gap: 2px;
	${GroupRow}:hover & {
		display: inline-flex;
	}
	${GroupRow}:focus-within & {
		display: inline-flex;
	}
`;

/** 组头动作按钮（18px，与分节头动作同规格） */
const GroupActionButton = styled.button`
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

/** 组头组件 props */
export type ExplorerOpenEditorsGroupHeaderProps = {
	/** 组显示名 */
	label: string;
	/** 组标识（动作回调回传） */
	groupId: string;
	/** 保存组回调（缺省不渲染保存动作） */
	onSaveGroup?: (groupId: string) => void;
	/** 关闭组回调（缺省不渲染关闭动作） */
	onCloseGroup?: (groupId: string) => void;
	/** 组保存进行中（保存按钮 loading 并禁用） */
	saving?: boolean;
	/** 组关闭进行中（关闭按钮 loading 并禁用） */
	closing?: boolean;
};

/**
 * 组头行渲染。
 * @param p 组名、组标识与组级动作回调
 */
export const ExplorerOpenEditorsGroupHeader = memo(function ExplorerOpenEditorsGroupHeader(
	p: ExplorerOpenEditorsGroupHeaderProps
) {
	const { t } = useI18n();
	/** 解构回调（保持 useCallback 依赖数组精确） */
	const { groupId, onSaveGroup, onCloseGroup } = p;
	/** 是否保存中（保存按钮 loading 并禁用） */
	const saving = p.saving === true;
	/** 是否关闭中（关闭按钮 loading 并禁用） */
	const closing = p.closing === true;
	/** 是否存在组级动作（无动作时不渲染动作容器） */
	const hasActions = onSaveGroup != null || onCloseGroup != null;
	/** 保存组（回传组标识；保存中忽略重复点击） */
	const handleSave = useCallback(() => {
		if (!saving) {
			onSaveGroup?.(groupId);
		}
	}, [onSaveGroup, groupId, saving]);
	/** 关闭组（回传组标识；关闭中忽略重复点击） */
	const handleClose = useCallback(() => {
		if (!closing) {
			onCloseGroup?.(groupId);
		}
	}, [onCloseGroup, groupId, closing]);
	return (
		<GroupRow role="group" aria-label={p.label}>
			<GroupTitle title={p.label}>{p.label}</GroupTitle>
			{hasActions ? (
				<GroupActions>
					{onSaveGroup ? (
						<GroupActionButton
							type="button"
							title={t(saving ? 'explorer.openEditorsSaving' : 'explorer.openEditorsSaveGroup')}
							aria-label={t(saving ? 'explorer.openEditorsSaving' : 'explorer.openEditorsSaveGroup')}
							aria-busy={saving}
							disabled={saving}
							onClick={handleSave}
						>
							{saving ? <SaveSpinner aria-hidden="true" /> : <ExplorerCodicon code={CodiconCode.saveAll} />}
						</GroupActionButton>
					) : null}
					{onCloseGroup ? (
						<GroupActionButton
							type="button"
							title={t(closing ? 'explorer.openEditorsClosingGroup' : 'explorer.openEditorsCloseGroup')}
							aria-label={t(closing ? 'explorer.openEditorsClosingGroup' : 'explorer.openEditorsCloseGroup')}
							aria-busy={closing}
							disabled={closing}
							onClick={handleClose}
						>
							{closing ? <SaveSpinner aria-hidden="true" /> : <ExplorerCodicon code={CodiconCode.closeAll} />}
						</GroupActionButton>
					) : null}
				</GroupActions>
			) : null}
		</GroupRow>
	);
});

/**
 * SCM 主提交动作行：VS Code 风格分裂按钮（图标 + 文本）与四项提交下拉。
 * 主按钮按仓库状态选择 提交 / 同步更改 / 发布分支 / 继续合并或变基；
 * 下拉仅保留 提交、提交（修补）、提交并推送、提交并同步，其余命令移至标题 More Actions。
 */

import { useCallback, useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../i18n';
import { ScmContextMenu, type ScmMenuItem } from '../ScmContextMenu';
import { ScmCodicon, type ScmCodiconName } from './ScmCodicon';
import type { ScmCommitPrimaryAction } from './types';

/** 主按钮当前承载的动作 */
export type ScmCommitButtonPrimaryKind =
	| 'commit'
	| 'commitDetached'
	| 'commitPush'
	| 'commitSync'
	| 'sync'
	| 'publish'
	| 'continueMerge'
	| 'continueRebase';

/** 主提交动作行组件属性 */
export interface ScmActionButtonRowProps {
	/** 主按钮动作类型 */
	primaryKind: ScmCommitButtonPrimaryKind;
	/** 主按钮文案 */
	primaryLabel: string;
	/** 主按钮悬浮标题 */
	primaryTitle: string;
	/** 主按钮图标 */
	primaryIcon: ScmCodiconName;
	/** 主按钮禁用条件（运行中仍可点击取消） */
	primaryDisabled: boolean;
	/** 提交菜单四项是否禁用（无变更 / 校验阻断） */
	commitDisabled: boolean;
	/** 是否有操作进行中 */
	running: boolean;
	/** 当前记忆的提交动作（用于菜单勾选语义，无勾选样式时仅作默认提示） */
	commitAction: ScmCommitPrimaryAction;
	/** 是否允许修补上次提交 */
	canAmend: boolean;
	/** 触发主按钮 */
	onPrimary(): void;
	/** 取消进行中的提交 */
	onCancel?(): void;
	/** 选择提交动作并执行 */
	onCommitAction(action: ScmCommitPrimaryAction): void;
}

/** SCM 主提交动作行 */
export function ScmActionButtonRow({
	primaryKind,
	primaryLabel,
	primaryTitle,
	primaryIcon,
	primaryDisabled,
	commitDisabled,
	running,
	commitAction,
	canAmend,
	onPrimary,
	onCancel,
	onCommitAction,
}: ScmActionButtonRowProps) {
	const { t } = useI18n();
	/** 菜单锚点（null 表示收起） */
	const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
	/** 提交四项统一禁用条件 */
	const commitItemsDisabled = commitDisabled || running;
	/** 仅普通分支提交类主按钮提供二级提交命令；分离头指针提交与同步/发布/继续操作无下拉 */
	const showMore = primaryKind === 'commit' || primaryKind === 'commitPush' || primaryKind === 'commitSync';

	// 主按钮动作类型切换时收起残留菜单
	useEffect(() => {
		setMenuPos(null);
	}, [primaryKind]);

	/** 打开分裂菜单并记录锚点 */
	const openMenu = useCallback(
		(event: ReactMouseEvent<HTMLButtonElement>) => {
			if (running || !showMore) {
				return;
			}
			event.stopPropagation();
			const rect = event.currentTarget.getBoundingClientRect();
			setMenuPos({ x: rect.left, y: rect.bottom + 2 });
		},
		[running, showMore],
	);

	/** 关闭分裂菜单 */
	const closeMenu = useCallback(() => {
		setMenuPos(null);
	}, []);

	/** 选中提交动作后收起菜单并执行 */
	const selectCommit = useCallback(
		(action: ScmCommitPrimaryAction) => {
			setMenuPos(null);
			onCommitAction(action);
		},
		[onCommitAction],
	);

	/** 下拉菜单项：VS Code 的四项提交命令（分组：提交/修补 与 推送/同步） */
	const items = useMemo<ScmMenuItem[]>(
		() => [
			{
				key: 'commit',
				label: t('scm.action.commitChanges'),
				icon: 'check',
				disabled: commitItemsDisabled,
				onClick: () => selectCommit('commit'),
			},
			{
				key: 'commitAmend',
				label: t('scm.action.commitAmend'),
				icon: 'check',
				disabled: commitItemsDisabled || !canAmend,
				onClick: () => selectCommit('commitAmend'),
			},
			{
				key: 'commitPush',
				label: t('scm.action.commitAndPush'),
				icon: 'arrowUp',
				separatorBefore: true,
				disabled: commitItemsDisabled,
				onClick: () => selectCommit('commitPush'),
			},
			{
				key: 'commitSync',
				label: t('scm.action.commitAndSync'),
				icon: 'sync',
				disabled: commitItemsDisabled,
				onClick: () => selectCommit('commitSync'),
			},
		],
		[canAmend, commitItemsDisabled, selectCommit, t],
	);

	/** 主按钮点击：运行中取消，否则触发主动作 */
	const handlePrimary = useCallback(() => {
		if (running) {
			(onCancel ?? onPrimary)();
			return;
		}
		onPrimary();
	}, [onCancel, onPrimary, running]);

	/** 运行中按钮切换为取消提示 */
	const label = running ? t('scm.cancelCommit') : primaryLabel;
	const title = running ? t('scm.cancelCommit') : primaryTitle;

	return (
		<div className="ref-scmv-action-row" data-primary-kind={primaryKind} data-commit-action={commitAction}>
			<button
				type="button"
				className={`ref-scmv-action-btn${running ? ' is-running' : ''}`}
				title={title}
				aria-label={title}
				aria-busy={running || undefined}
				disabled={primaryDisabled && !running}
				onClick={handlePrimary}
			>
				<ScmCodicon name={running ? 'stop' : primaryIcon} className="ref-scmv-action-icon" />
				<span className="ref-scmv-action-label">{label}</span>
			</button>
			{showMore ? (
				<button
					type="button"
					className="ref-scmv-action-more"
					title={t('scm.more')}
					aria-label={t('scm.more')}
					aria-haspopup="menu"
					aria-expanded={menuPos !== null}
					disabled={running}
					onClick={openMenu}
				>
					<ScmCodicon name="chevronDown" />
				</button>
			) : null}
			{menuPos ? (
				<ScmContextMenu x={menuPos.x} y={menuPos.y} items={items} onClose={closeMenu} />
			) : null}
		</div>
	);
}

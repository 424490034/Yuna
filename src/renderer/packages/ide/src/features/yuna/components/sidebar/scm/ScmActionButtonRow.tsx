/**
 * SCM 主提交动作行：全宽主按钮 + 右侧拆分菜单。
 *
 * 主按钮按运行态切换为取消，菜单按可用性列出提交、一次性动作、发布与同步。
 */

import { useCallback, useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../i18n';
import { ScmContextMenu, type ScmMenuItem } from '../ScmContextMenu';
import { ScmCodicon } from './ScmCodicon';
import type { ScmCommitOnceAction, ScmCommitPrimaryAction } from './types';

/** 主提交动作行组件属性 */
export interface ScmActionButtonRowProps {
	/** 当前主动作 */
	primary: ScmCommitPrimaryAction;
	/** 主按钮文案 */
	primaryLabel: string;
	/** 主按钮悬浮标题 */
	primaryTitle: string;
	/** 是否禁用全部动作 */
	disabled: boolean;
	/** 是否有提交进行中 */
	running: boolean;
	/** 是否允许修补上次提交 */
	canAmend: boolean;
	/** 是否允许签名提交 */
	canSignoff?: boolean;
	/** 是否允许跳过校验提交 */
	canNoVerify?: boolean;
	/** 是否允许发布分支 */
	canPublish: boolean;
	/** 是否允许提交全部更改（存在任意变更即可） */
	canCommitAll?: boolean;
	/** 触发主动作 */
	onPrimary(): void;
	/** 取消进行中的提交 */
	onCancel?(): void;
	/** 选择主动作 */
	onSelect(action: ScmCommitPrimaryAction): void;
	/** 选择一次性提交动作 */
	onSelectOnce?(action: ScmCommitOnceAction): void;
	/** 发布分支 */
	onPublish?(): void;
	/** 同步更改 */
	onSync?(): void;
}

/** SCM 主提交动作行 */
export function ScmActionButtonRow({
	primary,
	primaryLabel,
	primaryTitle,
	disabled,
	running,
	canAmend,
	canSignoff = false,
	canNoVerify = false,
	canPublish,
	canCommitAll = true,
	onPrimary,
	onCancel,
	onSelect,
	onSelectOnce,
	onPublish,
	onSync,
}: ScmActionButtonRowProps) {
	const { t } = useI18n();
	/** 菜单锚点（null 表示收起） */
	const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
	/** 非运行状态下才整体禁用 */
	const disabledAll = disabled && !running;

	/** 打开拆分菜单并记录锚点 */
	const openMenu = useCallback(
		(event: ReactMouseEvent<HTMLButtonElement>) => {
			if (running) {
				return;
			}
			event.stopPropagation();
			const rect = event.currentTarget.getBoundingClientRect();
			setMenuPos({ x: rect.left, y: rect.bottom });
		},
		[running],
	);

	/** 关闭拆分菜单 */
	const closeMenu = useCallback(() => {
		setMenuPos(null);
	}, []);

	/** 选中动作后收起菜单并回传 */
	const selectAction = useCallback(
		(action: ScmCommitPrimaryAction) => {
			setMenuPos(null);
			onSelect(action);
		},
		[onSelect],
	);

	/** 选中一次性动作后收起菜单并回传 */
	const selectOnce = useCallback(
		(action: ScmCommitOnceAction) => {
			setMenuPos(null);
			onSelectOnce?.(action);
		},
		[onSelectOnce],
	);

	/** 执行附加动作后收起菜单 */
	const runExtra = useCallback((action?: () => void) => {
		setMenuPos(null);
		action?.();
	}, []);

	/** 菜单项：提交动作 → 一次性动作 → 分隔线 → 发布/同步 */
	const items = useMemo<ScmMenuItem[]>(() => {
		const list: ScmMenuItem[] = [
			{
				key: 'commit',
				label: t('scm.action.commitChanges'),
				checked: primary === 'commit',
				disabled: disabledAll,
				onClick: () => selectAction('commit'),
			},
		];
		if (canAmend) {
			list.push({
				key: 'commitAmend',
				label: t('scm.action.commitAmend'),
				checked: primary === 'commitAmend',
				disabled: disabledAll,
				onClick: () => selectAction('commitAmend'),
			});
		}
		list.push(
			{
				key: 'commitPush',
				label: t('scm.action.commitAndPush'),
				checked: primary === 'commitPush',
				disabled: disabledAll,
				onClick: () => selectAction('commitPush'),
			},
			{
				key: 'commitSync',
				label: t('scm.action.commitAndSync'),
				checked: primary === 'commitSync',
				disabled: disabledAll,
				onClick: () => selectAction('commitSync'),
			},
		);
		if (canSignoff) {
			list.push({
				key: 'commitSignoff',
				label: t('scm.action.commitSigned'),
				disabled: disabledAll,
				onClick: () => selectOnce('commitSignoff'),
			});
		}
		list.push({
			key: 'commitAll',
			label: t('scm.action.commitAll'),
			disabled: running || !canCommitAll,
			onClick: () => selectOnce('commitAll'),
		});
		if (canNoVerify) {
			list.push({
				key: 'commitNoVerify',
				label: t('scm.action.commitNoVerify'),
				disabled: disabledAll,
				onClick: () => selectOnce('commitNoVerify'),
			});
		}
		if (canPublish) {
			list.push({
				key: 'publish',
				label: t('scm.action.publishBranch'),
				disabled: running,
				separatorBefore: true,
				onClick: () => runExtra(onPublish),
			});
		}
		list.push({
			key: 'sync',
			label: t('scm.action.syncChanges'),
			disabled: running,
			separatorBefore: !canPublish,
			onClick: () => runExtra(onSync),
		});
		return list;
	}, [canAmend, canNoVerify, canPublish, canSignoff, canCommitAll, disabledAll, running, onPublish, onSync, primary, runExtra, selectAction, selectOnce, t]);

	/** 主按钮点击：运行中取消，否则触发主提交 */
	const handlePrimary = useCallback(() => {
		if (running) {
			(onCancel ?? onPrimary)();
			return;
		}
		onPrimary();
	}, [onCancel, onPrimary, running]);

	/** 主按钮文案 */
	const label = running ? t('scm.cancelCommit') : primaryLabel;
	/** 主按钮悬浮标题 */
	const title = running ? t('scm.cancelCommit') : primaryTitle;

	return (
		<div className="ref-scmv-action-row">
			<button
				type="button"
				className={`ref-scmv-action-btn${running ? ' is-running' : ''}`}
				title={title}
				aria-label={title}
				aria-busy={running || undefined}
				disabled={disabledAll}
				onClick={handlePrimary}
			>
				<ScmCodicon name={running ? 'stop' : 'check'} className="ref-scmv-action-icon" />
				<span className="ref-scmv-action-label">{label}</span>
			</button>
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
			{menuPos ? (
				<ScmContextMenu x={menuPos.x} y={menuPos.y} items={items} onClose={closeMenu} />
			) : null}
		</div>
	);
}

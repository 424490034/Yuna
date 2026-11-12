/**
 * SCM Changes 视图：仓库头 + 提交输入 + 主提交动作 + 四个变更分组。
 *
 * 仅负责展示与事件转发，数据装配与副作用由上层 hooks 承担。
 */

import { useCallback, useMemo, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../i18n';
import { ScmCommitInput, type ScmCommitValidation } from './ScmCommitInput';
import { ScmRepositoryHeader } from './ScmRepositoryHeader';
import { ScmActionButtonRow } from './ScmActionButtonRow';
import { ScmGroupHeader, type ScmGroupAction } from './ScmGroupHeader';
import {
	ScmResourceTree,
	type ScmResourceTreeLabels,
	type ScmResourceTreeSelection,
} from './ScmResourceTree';
import { ScmResourceRow, type ScmResourceRowLabels } from './ScmResourceRow';
import type {
	ScmCommitPrimaryAction,
	ScmGroup,
	ScmGroupId,
	ScmRepositoryModel,
	ScmResource,
	ScmSortKey,
	ScmViewMode,
} from './types';

/** 提交输入区状态 */
export interface ScmChangesInputState {
	value: string;
	onChange(value: string): void;
	onCommit(): void;
	generating?: boolean;
	onGenerate?(): void;
	validation?: ScmCommitValidation | null;
	onClearValidation?(): void;
	historyPrevious?(): void;
	historyNext?(): void;
}

/** 主提交动作区状态 */
export interface ScmChangesPrimaryState {
	action: ScmCommitPrimaryAction;
	label: string;
	title: string;
	disabled: boolean;
	running: boolean;
	canAmend: boolean;
	canPublish: boolean;
	onPrimary(): void;
	onCancel?(): void;
	onSelect(action: ScmCommitPrimaryAction): void;
	onPublish?(): void;
	onSync?(): void;
}

/** 资源行内动作集合 */
export interface ScmRowActions {
	onOpenFile?(): void;
	onStage?(): void;
	onUnstage?(): void;
	onDiscard?(): void;
	onContextMenu(event: ReactMouseEvent): void;
}

/** SCM Changes 视图属性 */
export interface ScmChangesViewProps {
	model: ScmRepositoryModel;
	repoCollapsed: boolean;
	onToggleRepo(): void;
	onRefresh(): void;
	onMoreRepo(event: ReactMouseEvent): void;
	onCheckoutBranch(): void;
	onSync(): void;
	input: ScmChangesInputState;
	primary: ScmChangesPrimaryState;
	viewMode: ScmViewMode;
	sortKey: ScmSortKey;
	collapsedGroups: ReadonlySet<ScmGroupId>;
	onToggleGroup(id: ScmGroupId): void;
	groupActions(group: ScmGroup): ScmGroupAction[];
	onGroupContextMenu(group: ScmGroup, event: ReactMouseEvent): void;
	selection: ScmResourceTreeSelection;
	labels: ScmResourceTreeLabels;
	rowActions(resource: ScmResource): ScmRowActions;
	onOpenChange(resource: ScmResource): void;
	onMiddleClick(resource: ScmResource): void;
	emptyLabel: string;
}

/** SCM Changes 视图 */
export function ScmChangesView({
	model,
	repoCollapsed,
	onToggleRepo,
	onRefresh,
	onMoreRepo,
	onCheckoutBranch,
	onSync,
	input,
	primary,
	viewMode,
	sortKey,
	collapsedGroups,
	onToggleGroup,
	groupActions,
	onGroupContextMenu,
	selection,
	labels,
	rowActions,
	onOpenChange,
	onMiddleClick,
	emptyLabel,
}: ScmChangesViewProps) {
	const { t } = useI18n();
	/** 树范围选择占位（选择上下文由上层维护） */
	const noopSelect = useCallback(() => undefined, []);
	/** 行内操作文案 */
	const rowLabels = useMemo<ScmResourceRowLabels>(
		() => ({
			openChange: t('scm.ctx.openChange'),
			openFile: t('scm.ctx.openFile'),
			stage: t('scm.ctx.stage'),
			unstage: t('scm.ctx.unstage'),
			discard: t('scm.ctx.discard'),
		}),
		[t],
	);

	/** 渲染单个资源行（行内动作由外部装配） */
	const renderRow = useCallback(
		(resource: ScmResource, depth: number, showDir: boolean) => {
			const actions = rowActions(resource);
			return (
				<ScmResourceRow
					resource={resource}
					depth={depth}
					showDir={showDir}
					selected={selection.selected.has(resource.rel)}
					focused={selection.focusRel === resource.rel}
					hasSelectionContext
					labels={rowLabels}
					onSelect={(event) => selection.onRowClick(resource.rel, event)}
					onOpenChange={() => onOpenChange(resource)}
					onOpenFile={() => actions.onOpenFile?.()}
					onStage={actions.onStage ? () => actions.onStage?.() : undefined}
					onUnstage={actions.onUnstage ? () => actions.onUnstage?.() : undefined}
					onDiscard={actions.onDiscard ? () => actions.onDiscard?.() : undefined}
					onContextMenu={actions.onContextMenu}
					onMiddleClick={() => onMiddleClick(resource)}
				/>
			);
		},
		[rowActions, rowLabels, selection, onOpenChange, onMiddleClick],
	);

	return (
		<div className="ref-scmv-changes">
			<ScmRepositoryHeader
				model={model}
				collapsed={repoCollapsed}
				onToggle={onToggleRepo}
				onRefresh={onRefresh}
				onMore={onMoreRepo}
				onCheckoutBranch={onCheckoutBranch}
				onSync={onSync}
				onCommitPrimary={primary.onPrimary}
				busy={primary.running}
				commitLabel={primary.label}
			/>
			<ScmCommitInput
				value={input.value}
				onChange={input.onChange}
				onCommit={input.onCommit}
				branch={model.branch}
				disabled={primary.disabled}
				busy={primary.running}
				generating={input.generating}
				onGenerate={input.onGenerate}
				validation={input.validation}
				onClearValidation={input.onClearValidation}
				onHistoryPrevious={input.historyPrevious}
				onHistoryNext={input.historyNext}
			/>
			<ScmActionButtonRow
				primary={primary.action}
				primaryLabel={primary.label}
				primaryTitle={primary.title}
				disabled={primary.disabled}
				running={primary.running}
				canAmend={primary.canAmend}
				canPublish={primary.canPublish}
				onPrimary={primary.onPrimary}
				onCancel={primary.onCancel}
				onSelect={primary.onSelect}
				onPublish={primary.onPublish}
				onSync={primary.onSync}
			/>
			{model.groups.length === 0 ? <div className="ref-scmv-empty">{emptyLabel}</div> : null}
			{model.groups.map((group) => {
				const collapsed = collapsedGroups.has(group.id);
				return (
					<section key={group.id} className="ref-scmv-group" data-group={group.id}>
						<ScmGroupHeader
							group={group}
							collapsed={collapsed}
							label={t(group.labelKey)}
							onToggle={() => onToggleGroup(group.id)}
							actions={groupActions(group)}
							onContextMenu={(event) => onGroupContextMenu(group, event)}
						/>
						{!collapsed ? (
							<ScmResourceTree
								group={group}
								viewMode={viewMode}
								sortKey={sortKey}
								selection={selection}
								renderRow={renderRow}
								labels={labels}
								emptyLabel={emptyLabel}
								onRangeSelect={noopSelect}
								onToggleFocus={noopSelect}
							/>
						) : null}
					</section>
				);
			})}
		</div>
	);
}

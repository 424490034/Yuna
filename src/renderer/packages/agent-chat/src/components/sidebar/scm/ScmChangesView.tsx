/**
 * SCM Changes 视图：仓库头 + 提交输入 + 主提交动作 + 四个变更分组。
 *
 * 仅负责展示与事件转发，数据装配与副作用由上层 hooks 承担。
 */

import { useCallback, useMemo, type MouseEvent as ReactMouseEvent } from 'react';
import { Button, ConfigProvider, Space } from 'antd';
import { useI18n } from '../../../i18n';
import { EditorThemeModal } from '../../common/editorThemeModal.styles';
import { ScmCommitInput, type ScmCommitValidation } from './ScmCommitInput';
import { ScmRepositoryHeader } from './ScmRepositoryHeader';
import { ScmActionButtonRow, type ScmCommitButtonPrimaryKind } from './ScmActionButtonRow';
import type { ScmCodiconName } from './ScmCodicon';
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
	/** 输入框行数上下限与字号（设置项驱动） */
	minLines?: number;
	maxLines?: number;
	fontSize?: number;
}

/** 智能提交提示状态（无暂存变更时确认是否全量暂存并提交） */
export interface ScmSmartCommitPromptState {
	/** 是否展示 */
	open: boolean;
	/** 提交执行中 */
	busy: boolean;
	/** 是 */
	onYes(): void;
	/** 始终 */
	onAlways(): void;
	/** 从不 */
	onNever(): void;
	/** 取消 */
	onCancel(): void;
}

/** 主提交动作区状态 */
export interface ScmChangesPrimaryState {
	/** 主按钮动作类型 */
	kind: ScmCommitButtonPrimaryKind;
	/** 主按钮文案 */
	label: string;
	/** 主按钮悬浮标题 */
	title: string;
	/** 主按钮图标 */
	icon: ScmCodiconName;
	/** 主按钮禁用 */
	disabled: boolean;
	/** 提交四项禁用 */
	commitDisabled: boolean;
	/** 是否有提交/同步进行中 */
	running: boolean;
	/** 当前记忆的提交动作 */
	action: ScmCommitPrimaryAction;
	/** 是否允许修补上次提交 */
	canAmend: boolean;
	onPrimary(): void;
	onCancel?(): void;
	onSelect(action: ScmCommitPrimaryAction): void;
	/** 无暂存变更时的智能提交提示（缺省不渲染） */
	smartCommitPrompt?: ScmSmartCommitPromptState;
}

/** 弹窗按钮配置：关闭双汉字自动插入空格 */
const MODAL_BUTTON_CONFIG = { autoInsertSpace: false };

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
	/** 自动定位目标行 */
	revealRel?: string;
	/** 自动定位信号 */
	revealToken?: number;
	/** 是否显示提交动作按钮行 */
	showActionButton?: boolean;
	/** 树模式是否压缩单链目录 */
	compactFolders?: boolean;
	/** 单击变更行打开差异（true 时行内图标改为打开文件） */
	openDiffOnClick?: boolean;
	/** 单仓库时不渲染仓库头行 */
	hideRepoHeader?: boolean;
}

/** SCM Changes 视图 */
export function ScmChangesView({
	model,
	repoCollapsed,
	onToggleRepo,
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
	revealRel,
	revealToken,
	showActionButton = true,
	compactFolders = true,
	openDiffOnClick = true,
	hideRepoHeader = false,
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
					showOpenAction
					openAction={openDiffOnClick ? 'file' : 'diff'}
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
		[rowActions, rowLabels, selection, openDiffOnClick, onOpenChange, onMiddleClick],
	);

	return (
		<div className="ref-scmv-changes">
			{hideRepoHeader ? null : (
				<ScmRepositoryHeader
				model={model}
				collapsed={repoCollapsed}
				onToggle={onToggleRepo}
				onMore={onMoreRepo}
				onCheckoutBranch={onCheckoutBranch}
				onSync={onSync}
				busy={primary.running}
			/>
			)}
			<ScmCommitInput
				value={input.value}
				onChange={input.onChange}
				onCommit={input.onCommit}
				branch={model.branch}
				disabled={primary.running}
				busy={primary.running}
				generating={input.generating}
				onGenerate={input.onGenerate}
				validation={input.validation}
				onClearValidation={input.onClearValidation}
				onHistoryPrevious={input.historyPrevious}
				onHistoryNext={input.historyNext}
				minLineCount={input.minLines}
				maxLineCount={input.maxLines}
				fontSize={input.fontSize}
			/>
			{showActionButton ? (
				<ScmActionButtonRow
					primaryKind={primary.kind}
					primaryTitle={primary.title}
					primaryIcon={primary.icon}
					primaryDisabled={primary.disabled}
					commitDisabled={primary.commitDisabled}
					running={primary.running}
					commitAction={primary.action}
					canAmend={primary.canAmend}
					onPrimary={primary.onPrimary}
					onCancel={primary.onCancel}
					onCommitAction={primary.onSelect}
				/>
			) : null}
			{primary.smartCommitPrompt ? (
				<ConfigProvider button={MODAL_BUTTON_CONFIG}>
					<EditorThemeModal
						open={primary.smartCommitPrompt.open}
						title={t('scm.commit')}
						zIndex={12000}
						destroyOnHidden
						onCancel={primary.smartCommitPrompt.onCancel}
						footer={
							<Space>
								<Button
									type="primary"
									loading={primary.smartCommitPrompt.busy}
									onClick={primary.smartCommitPrompt.onYes}
								>
									{t('common.yes')}
								</Button>
								<Button
									disabled={primary.smartCommitPrompt.busy}
									onClick={primary.smartCommitPrompt.onAlways}
								>
									{t('common.always')}
								</Button>
								<Button
									disabled={primary.smartCommitPrompt.busy}
									onClick={primary.smartCommitPrompt.onNever}
								>
									{t('common.never')}
								</Button>
								<Button
									disabled={primary.smartCommitPrompt.busy}
									onClick={primary.smartCommitPrompt.onCancel}
								>
									{t('common.cancel')}
								</Button>
							</Space>
						}
					>
						<p>{t('scm.confirm.suggestSmartCommit')}</p>
					</EditorThemeModal>
				</ConfigProvider>
			) : null}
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
								revealRel={revealRel}
								revealToken={revealToken}
								compactFolders={compactFolders}
							/>
						) : null}
					</section>
				);
			})}
		</div>
	);
}

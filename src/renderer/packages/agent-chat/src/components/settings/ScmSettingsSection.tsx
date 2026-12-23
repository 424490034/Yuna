/**
 * 源代码管理设置区：视图模式、未跟踪文件归属、提交输入与提交行为偏好。
 * 所有开关即时写入 SCM 视图偏好 store，编辑器左栏与智能体右栏同步生效。
 */
import { useCallback, useMemo } from 'react';
import { InputNumber } from 'antd';
import { useI18n } from '../../i18n';
import {
	useScmViewPrefs,
	type ScmPostCommitCommand,
	type ScmUntrackedChangesPref,
	type ScmViewMode,
	type ScmViewSortKey,
} from '../../hooks/useScmViewPrefs';
import { VoidSelect } from '../common/VoidSelect';
import { settingsOverlayConfirm } from './SettingsOverlayShells';
import './scmSettings.css';

/** 下拉字段属性 */
type SelectFieldProps = {
	/** 字段 id（关联 label） */
	id: string;
	/** 字段标题 */
	label: string;
	/** 当前值 */
	value: string;
	/** 可选项 */
	options: Array<{ value: string; label: string }>;
	/** 值变更 */
	onChange: (value: string) => void;
};

/** 下拉字段行 */
function SelectField({ id, label, value, options, onChange }: SelectFieldProps) {
	return (
		<div className="ref-settings-git-field">
			<label className="ref-settings-git-label" htmlFor={id}>
				{label}
			</label>
			<VoidSelect id={id} value={value} onChange={onChange} options={options} ariaLabel={label} />
		</div>
	);
}

/** 开关字段属性 */
type ToggleFieldProps = {
	/** 字段标题 */
	title: string;
	/** 字段说明 */
	desc: string;
	/** 是否开启 */
	checked: boolean;
	/** 开关变更 */
	onChange: (next: boolean) => void;
};

/** 开关字段行 */
function ToggleField({ title, desc, checked, onChange }: ToggleFieldProps) {
	/** 点击开关时回传取反值 */
	const handleClick = useCallback(() => {
		onChange(!checked);
	}, [checked, onChange]);

	return (
		<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
			<div>
				<div className="ref-settings-agent-card-title">{title}</div>
				<p className="ref-settings-agent-card-desc">{desc}</p>
			</div>
			<button
				type="button"
				className={`ref-settings-toggle ${checked ? 'is-on' : ''}`}
				role="switch"
				aria-checked={checked}
				aria-label={title}
				onClick={handleClick}
			>
				<span className="ref-settings-toggle-knob" />
			</button>
		</div>
	);
}

/** 源代码管理设置区组件 */
export function ScmSettingsSection() {
	const { t } = useI18n();
	// 当前偏好与全部设置动作
	const prefs = useScmViewPrefs();
	// 交互回调依赖的设置动作
	const {
		setViewMode,
		setSortKey,
		setUntrackedChanges,
		setPostCommitCommand,
		setInputMinLineCount,
		setInputMaxLineCount,
		setInputFontSize,
		reset,
	} = prefs;

	// 变更视图选项
	const viewModeOptions = useMemo(
		() => [
			{ value: 'tree', label: t('settings.scm.viewModeTree') },
			{ value: 'list', label: t('settings.scm.viewModeList') },
		],
		[t],
	);
	// 排序方式选项
	const sortKeyOptions = useMemo(
		() => [
			{ value: 'path', label: t('settings.scm.sortPath') },
			{ value: 'name', label: t('settings.scm.sortName') },
			{ value: 'status', label: t('settings.scm.sortStatus') },
		],
		[t],
	);
	// 未跟踪文件展示方式选项
	const untrackedOptions = useMemo(
		() => [
			{ value: 'mixed', label: t('settings.scm.untrackedMixed') },
			{ value: 'separate', label: t('settings.scm.untrackedSeparate') },
			{ value: 'hidden', label: t('settings.scm.untrackedHidden') },
		],
		[t],
	);
	// 提交后动作选项
	const postCommitOptions = useMemo(
		() => [
			{ value: 'none', label: t('settings.scm.postCommitNone') },
			{ value: 'push', label: t('settings.scm.postCommitPush') },
			{ value: 'sync', label: t('settings.scm.postCommitSync') },
		],
		[t],
	);

	/** 变更视图变更 */
	const handleViewModeChange = useCallback(
		(value: string) => {
			if (value === 'tree' || value === 'list') {
				setViewMode(value as ScmViewMode);
			}
		},
		[setViewMode],
	);

	/** 排序方式变更 */
	const handleSortKeyChange = useCallback(
		(value: string) => {
			if (value === 'path' || value === 'name' || value === 'status') {
				setSortKey(value as ScmViewSortKey);
			}
		},
		[setSortKey],
	);

	/** 未跟踪文件展示方式变更 */
	const handleUntrackedChange = useCallback(
		(value: string) => {
			if (value === 'mixed' || value === 'separate' || value === 'hidden') {
				setUntrackedChanges(value as ScmUntrackedChangesPref);
			}
		},
		[setUntrackedChanges],
	);

	/** 提交后动作变更 */
	const handlePostCommitChange = useCallback(
		(value: string) => {
			if (value === 'none' || value === 'push' || value === 'sync') {
				setPostCommitCommand(value as ScmPostCommitCommand);
			}
		},
		[setPostCommitCommand],
	);

	/** 最小行数变更（非数字输入忽略） */
	const handleMinLineChange = useCallback(
		(value: number | string | null) => {
			if (typeof value === 'number' && Number.isFinite(value)) {
				setInputMinLineCount(value);
			}
		},
		[setInputMinLineCount],
	);

	/** 最大行数变更（非数字输入忽略） */
	const handleMaxLineChange = useCallback(
		(value: number | string | null) => {
			if (typeof value === 'number' && Number.isFinite(value)) {
				setInputMaxLineCount(value);
			}
		},
		[setInputMaxLineCount],
	);

	/** 提交输入字号变更（非数字输入忽略） */
	const handleFontSizeChange = useCallback(
		(value: number | string | null) => {
			if (typeof value === 'number' && Number.isFinite(value)) {
				setInputFontSize(value);
			}
		},
		[setInputFontSize],
	);

	/** 恢复默认偏好（先二次确认，避免误触丢失自定义） */
	const handleReset = useCallback(() => {
		settingsOverlayConfirm({
			title: t('settings.scm.reset'),
			okText: t('common.confirm'),
			cancelText: t('common.cancel'),
			danger: true,
			onOk: () => reset(),
		});
	}, [reset, t]);

	return (
		<section className="ref-settings-agent-section ref-scm-settings" data-testid="settings-scm-section">
			<h2 className="ref-settings-agent-section-title">{t('settings.scm.title')}</h2>
			<div className="ref-scm-settings-cards">
				<div className="ref-settings-agent-card" data-testid="settings-scm-view-card">
					<div className="ref-settings-agent-card-title">{t('settings.scm.viewGroup')}</div>
					<SelectField
						id="scm-view-mode"
						label={t('settings.scm.viewModeLabel')}
						value={prefs.viewMode}
						options={viewModeOptions}
						onChange={handleViewModeChange}
					/>
					<SelectField
						id="scm-sort-key"
						label={t('settings.scm.sortKeyLabel')}
						value={prefs.sortKey}
						options={sortKeyOptions}
						onChange={handleSortKeyChange}
					/>
					<SelectField
						id="scm-untracked-changes"
						label={t('settings.scm.untrackedChangesLabel')}
						value={prefs.untrackedChanges}
						options={untrackedOptions}
						onChange={handleUntrackedChange}
					/>
					<ToggleField
						title={t('settings.scm.alwaysShowStagedChangesGroup')}
						desc={t('settings.scm.alwaysShowStagedChangesGroupDesc')}
						checked={prefs.alwaysShowStagedChangesGroup}
						onChange={prefs.setAlwaysShowStagedChangesGroup}
					/>
					<ToggleField
						title={t('settings.scm.alwaysShowActions')}
						desc={t('settings.scm.alwaysShowActionsDesc')}
						checked={prefs.alwaysShowActions}
						onChange={prefs.setAlwaysShowActions}
					/>
					<ToggleField
						title={t('settings.scm.autoReveal')}
						desc={t('settings.scm.autoRevealDesc')}
						checked={prefs.autoReveal}
						onChange={prefs.setAutoReveal}
					/>
					<ToggleField
						title={t('settings.scm.openDiffOnClick')}
						desc={t('settings.scm.openDiffOnClickDesc')}
						checked={prefs.openDiffOnClick}
						onChange={prefs.setOpenDiffOnClick}
					/>
					<ToggleField
						title={t('settings.scm.showActionButton')}
						desc={t('settings.scm.showActionButtonDesc')}
						checked={prefs.showActionButton}
						onChange={prefs.setShowActionButton}
					/>
					<ToggleField
						title={t('settings.scm.showInputActionButton')}
						desc={t('settings.scm.showInputActionButtonDesc')}
						checked={prefs.showInputActionButton}
						onChange={prefs.setShowInputActionButton}
					/>
					<ToggleField
						title={t('settings.scm.compactFolders')}
						desc={t('settings.scm.compactFoldersDesc')}
						checked={prefs.compactFolders}
						onChange={prefs.setCompactFolders}
					/>
					<ToggleField
						title={t('settings.scm.alwaysShowRepositories')}
						desc={t('settings.scm.alwaysShowRepositoriesDesc')}
						checked={prefs.alwaysShowRepositories}
						onChange={prefs.setAlwaysShowRepositories}
					/>
				</div>
				<div className="ref-settings-agent-card" data-testid="settings-scm-input-card">
					<div className="ref-settings-agent-card-title">{t('settings.scm.inputGroup')}</div>
					<p className="ref-settings-agent-card-desc">{t('settings.scm.inputLineHint')}</p>
					<div className="ref-settings-git-field">
						<label className="ref-settings-git-label" htmlFor="scm-input-min-lines">
							{t('settings.scm.inputMinLineCount')}
						</label>
						<InputNumber
							id="scm-input-min-lines"
							className="ref-scm-settings-number"
							min={1}
							max={50}
							controls={false}
							value={prefs.inputMinLineCount}
							onChange={handleMinLineChange}
							aria-label={t('settings.scm.inputMinLineCount')}
						/>
					</div>
					<div className="ref-settings-git-field">
						<label className="ref-settings-git-label" htmlFor="scm-input-max-lines">
							{t('settings.scm.inputMaxLineCount')}
						</label>
						<InputNumber
							id="scm-input-max-lines"
							className="ref-scm-settings-number"
							min={1}
							max={50}
							controls={false}
							value={prefs.inputMaxLineCount}
							onChange={handleMaxLineChange}
							aria-label={t('settings.scm.inputMaxLineCount')}
						/>
					</div>
					<div className="ref-settings-git-field">
						<label className="ref-settings-git-label" htmlFor="scm-input-font-size">
							{t('settings.scm.inputFontSize')}
						</label>
						<InputNumber
							id="scm-input-font-size"
							className="ref-scm-settings-number"
							min={8}
							max={32}
							controls={false}
							value={prefs.inputFontSize}
							onChange={handleFontSizeChange}
							aria-label={t('settings.scm.inputFontSize')}
						/>
					</div>
				</div>
				<div className="ref-settings-agent-card" data-testid="settings-scm-commit-card">
					<div className="ref-settings-agent-card-title">{t('settings.scm.commitGroup')}</div>
					<ToggleField
						title={t('settings.scm.enableSmartCommit')}
						desc={t('settings.scm.enableSmartCommitDesc')}
						checked={prefs.enableSmartCommit}
						onChange={prefs.setEnableSmartCommit}
					/>
					<ToggleField
						title={t('settings.scm.suggestSmartCommit')}
						desc={t('settings.scm.suggestSmartCommitDesc')}
						checked={prefs.suggestSmartCommit}
						onChange={prefs.setSuggestSmartCommit}
					/>
					<SelectField
						id="scm-post-commit-command"
						label={t('settings.scm.postCommitCommandLabel')}
						value={prefs.postCommitCommand}
						options={postCommitOptions}
						onChange={handlePostCommitChange}
					/>
					<ToggleField
						title={t('settings.scm.alwaysSignOff')}
						desc={t('settings.scm.alwaysSignOffDesc')}
						checked={prefs.alwaysSignOff}
						onChange={prefs.setAlwaysSignOff}
					/>
					<ToggleField
						title={t('settings.scm.allowNoVerifyCommit')}
						desc={t('settings.scm.allowNoVerifyCommitDesc')}
						checked={prefs.allowNoVerifyCommit}
						onChange={prefs.setAllowNoVerifyCommit}
					/>
					<ToggleField
						title={t('settings.scm.confirmDiscard')}
						desc={t('settings.scm.confirmDiscardDesc')}
						checked={prefs.confirmDiscard}
						onChange={prefs.setConfirmDiscard}
					/>
					<ToggleField
						title={t('settings.scm.confirmEmptyCommits')}
						desc={t('settings.scm.confirmEmptyCommitsDesc')}
						checked={prefs.confirmEmptyCommits}
						onChange={prefs.setConfirmEmptyCommits}
					/>
					<button
						type="button"
						className="ref-settings-agent-new-btn ref-scm-settings-reset"
						onClick={handleReset}
						data-testid="settings-scm-reset"
					>
						{t('settings.scm.reset')}
					</button>
				</div>
			</div>
		</section>
	);
}

/**
 * 搜索设置面板：作为设置页「搜索」分类的完整内容。
 *
 * 覆盖 search.exclude / files.exclude / maxResults / maxFileSize / followSymlinks /
 * smartCase / useIgnoreFiles 三态 / files.encoding，与主流编辑器同名同默认值。
 * 全部字段走 searchSettings 持久化模块，变更即时生效（下次搜索读取）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import {
	formatGlobList,
	parseGlobList,
	readSearchSettings,
	SEARCH_ENCODING_OPTIONS,
	writeSearchSettings,
	type SearchSettings,
} from '../../utils/searchSettings';

/** 结果上限可选项（null = 不限量） */
const MAX_RESULTS_OPTIONS: ReadonlyArray<{ value: string; labelKey: string }> = [
	{ value: '1000', labelKey: 'settings.search.maxResults1k' },
	{ value: '10000', labelKey: 'settings.search.maxResults10k' },
	{ value: '20000', labelKey: 'settings.search.maxResults20k' },
	{ value: '50000', labelKey: 'settings.search.maxResults50k' },
	{ value: 'unlimited', labelKey: 'settings.search.maxResultsUnlimited' },
];

/** 单文件大小上限可选项（MB，0 = 不限制） */
const MAX_FILE_SIZE_OPTIONS: ReadonlyArray<{ value: string; labelKey: string }> = [
	{ value: '0', labelKey: 'settings.search.maxFileSizeUnlimited' },
	{ value: '1', labelKey: 'settings.search.maxFileSize1' },
	{ value: '5', labelKey: 'settings.search.maxFileSize5' },
	{ value: '20', labelKey: 'settings.search.maxFileSize20' },
	{ value: '50', labelKey: 'settings.search.maxFileSize50' },
	{ value: '100', labelKey: 'settings.search.maxFileSize100' },
];

/** 搜索设置面板组件 */
export function SettingsSearchPanel() {
	// 当前语言包
	const { t } = useI18n();
	// 持久化配置（挂载时读取一次；草稿与设置同口径，避免重复读存储）
	const [initial] = useState<SearchSettings>(() => readSearchSettings());
	const [settings, setSettings] = useState<SearchSettings>(initial);
	// 排除项文本框草稿（失焦时才落到设置，避免逐字符触发全局重搜）
	const [searchExcludeDraft, setSearchExcludeDraft] = useState(() => formatGlobList(initial.searchExclude));
	const [filesExcludeDraft, setFilesExcludeDraft] = useState(() => formatGlobList(initial.filesExclude));

	// 面板挂载时重新读取持久化配置，避免与其他窗口的改动不一致
	useEffect(() => {
		const current = readSearchSettings();
		setSettings(current);
		setSearchExcludeDraft(formatGlobList(current.searchExclude));
		setFilesExcludeDraft(formatGlobList(current.filesExclude));
	}, []);

	/** 通用字段更新并立即持久化 */
	const patch = useCallback((next: Partial<SearchSettings>) => {
		setSettings((prev) => {
			const merged = { ...prev, ...next };
			writeSearchSettings(merged);
			return merged;
		});
	}, []);

	/** 结果上限下拉变更（unlimited → null） */
	const handleMaxResultsChange = useCallback(
		(value: string) => {
			patch({ maxResults: value === 'unlimited' ? null : Number.parseInt(value, 10) });
		},
		[patch],
	);

	/** 单文件大小上限下拉变更（MB → 数值） */
	const handleMaxFileSizeChange = useCallback(
		(value: string) => {
			const parsed = Number.parseInt(value, 10);
			patch({ maxFileSizeMb: Number.isFinite(parsed) ? parsed : 0 });
		},
		[patch],
	);

	/** 编码下拉变更 */
	const handleEncodingChange = useCallback(
		(value: string) => {
			patch({ encoding: value });
		},
		[patch],
	);

	// 当前值不在预设列表时补入，避免 Select 显示空值
	const maxResultsOptions = useMemo(() => {
		const current = settings.maxResults === null ? 'unlimited' : String(settings.maxResults);
		const list = MAX_RESULTS_OPTIONS.some((o) => o.value === current) ? MAX_RESULTS_OPTIONS : [...MAX_RESULTS_OPTIONS, { value: current, labelKey: '' }];
		return list.map((o) => ({ value: o.value, label: o.labelKey ? t(o.labelKey) : String(settings.maxResults) }));
	}, [settings.maxResults, t]);

	// 单文件大小同理补入自定义值
	const maxFileSizeOptions = useMemo(() => {
		const current = String(settings.maxFileSizeMb);
		const list = MAX_FILE_SIZE_OPTIONS.some((o) => o.value === current) ? MAX_FILE_SIZE_OPTIONS : [...MAX_FILE_SIZE_OPTIONS, { value: current, labelKey: '' }];
		return list.map((o) => ({ value: o.value, label: o.labelKey ? t(o.labelKey) : `${settings.maxFileSizeMb} MB` }));
	}, [settings.maxFileSizeMb, t]);

	// 编码下拉选项
	const encodingOptions = useMemo(() => SEARCH_ENCODING_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) })), [t]);

	// 全局/父目录忽略依赖主开关
	const ignoreDepDisabled = !settings.useIgnoreFiles;

	return (
		<div className="ref-settings-agent-card" data-testid="settings-search-panel">
			<div className="ref-settings-agent-card-title">{t('settings.search.title')}</div>
			<p className="ref-settings-agent-card-desc">{t('settings.search.desc')}</p>

			{/* AI 检索继承开关：关闭时使用内置默认检索范围 */}
			<ToggleRow
				id="search-ai-use-ide-settings"
				label={t('settings.search.aiUseIdeSearchSettings')}
				checked={settings.aiUseIdeSearchSettings}
				onChange={(v) => patch({ aiUseIdeSearchSettings: v })}
			/>
			<p className="ref-settings-agent-card-desc">{t('settings.search.aiUseIdeSearchSettingsHint')}</p>

			{/* 排除规则：两套 glob 独立编辑 */}
			<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="search-exclude">
					{t('settings.search.excludeLabel')}
				</label>
				<textarea
					id="search-exclude"
					className="ref-settings-search-textarea"
					value={searchExcludeDraft}
					rows={4}
					spellCheck={false}
					placeholder={t('settings.search.excludePlaceholder')}
					onChange={(e) => setSearchExcludeDraft(e.target.value)}
					onBlur={() => patch({ searchExclude: parseGlobList(searchExcludeDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('settings.search.excludeHint')}</p>
			</div>
			<div className="ref-settings-search-field">
				<label className="ref-settings-git-label" htmlFor="files-exclude">
					{t('settings.search.filesExcludeLabel')}
				</label>
				<textarea
					id="files-exclude"
					className="ref-settings-search-textarea"
					value={filesExcludeDraft}
					rows={4}
					spellCheck={false}
					placeholder={t('settings.search.filesExcludePlaceholder')}
					onChange={(e) => setFilesExcludeDraft(e.target.value)}
					onBlur={() => patch({ filesExclude: parseGlobList(filesExcludeDraft) })}
				/>
				<p className="ref-settings-agent-card-desc">{t('settings.search.filesExcludeHint')}</p>
			</div>

			{/* 规模控制 */}
			<div className="ref-settings-search-field">
				<span className="ref-settings-git-label">{t('settings.search.maxResultsLabel')}</span>
				<VoidSelect
					id="search-max-results"
					value={settings.maxResults === null ? 'unlimited' : String(settings.maxResults)}
					onChange={handleMaxResultsChange}
					options={maxResultsOptions}
					ariaLabel={t('settings.search.maxResultsLabel')}
				/>
			</div>
			<div className="ref-settings-search-field">
				<span className="ref-settings-git-label">{t('settings.search.maxFileSizeLabel')}</span>
				<VoidSelect
					id="search-max-file-size"
					value={String(settings.maxFileSizeMb)}
					onChange={handleMaxFileSizeChange}
					options={maxFileSizeOptions}
					ariaLabel={t('settings.search.maxFileSizeLabel')}
				/>
			</div>

			{/* 匹配与遍历行为 */}
			<div className="ref-settings-search-field">
				<span className="ref-settings-git-label">{t('settings.search.encodingLabel')}</span>
				<VoidSelect
					id="search-encoding"
					value={settings.encoding}
					onChange={handleEncodingChange}
					options={encodingOptions}
					ariaLabel={t('settings.search.encodingLabel')}
				/>
				<p className="ref-settings-agent-card-desc">{t('settings.search.encodingHint')}</p>
			</div>
			<ToggleRow
				id="search-follow-symlinks"
				label={t('settings.search.followSymlinks')}
				checked={settings.followSymlinks}
				onChange={(v) => patch({ followSymlinks: v })}
			/>
			<ToggleRow
				id="search-smart-case"
				label={t('settings.search.smartCase')}
				checked={settings.smartCase}
				onChange={(v) => patch({ smartCase: v })}
			/>
			<ToggleRow
				id="search-show-line-numbers"
				label={t('settings.search.showLineNumbers')}
				checked={settings.showLineNumbers}
				onChange={(v) => patch({ showLineNumbers: v })}
			/>
			<ToggleRow
				id="search-use-ignore-files"
				label={t('settings.search.useIgnoreFiles')}
				checked={settings.useIgnoreFiles}
				onChange={(v) => patch({ useIgnoreFiles: v, useGlobalIgnoreFiles: v ? settings.useGlobalIgnoreFiles : false, useParentIgnoreFiles: v ? settings.useParentIgnoreFiles : false })}
			/>
			<ToggleRow
				id="search-use-global-ignore-files"
				label={t('settings.search.useGlobalIgnoreFiles')}
				checked={settings.useGlobalIgnoreFiles}
				disabled={ignoreDepDisabled}
				onChange={(v) => patch({ useGlobalIgnoreFiles: v })}
			/>
			<ToggleRow
				id="search-use-parent-ignore-files"
				label={t('settings.search.useParentIgnoreFiles')}
				checked={settings.useParentIgnoreFiles}
				disabled={ignoreDepDisabled}
				onChange={(v) => patch({ useParentIgnoreFiles: v })}
			/>
		</div>
	);
}

/** 开关行 */
function ToggleRow(props: {
	id: string;
	label: string;
	checked: boolean;
	disabled?: boolean;
	onChange: (next: boolean) => void;
}) {
	const { id, label, checked, disabled, onChange } = props;
	return (
		<div className="ref-settings-search-field">
			<label className="ref-settings-toggle-row" htmlFor={id}>
				<input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
				<span className="ref-settings-toggle-text">{label}</span>
			</label>
		</div>
	);
}

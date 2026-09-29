/**
 * 源代码管理设置面板：承载 Git 相关的行为类设置。
 * 当前包含自动抓取（作用域三态 + 抓取周期）。
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { VoidSelect } from '../common/VoidSelect';
import {
	MIN_AUTOFETCH_INTERVAL_SEC,
	readAutofetchConfig,
	writeAutofetchConfig,
	type GitAutofetchConfig,
	type GitAutofetchMode,
} from '../../hooks/useGitAutofetch';

type SettingsGitPanelProps = {
	/** 是否已打开工作区（未打开时自动抓取无意义，控件置灰） */
	workspaceOpen: boolean;
};

/** 抓取周期可选项（秒），下限与 hook 保持一致 */
const INTERVAL_OPTIONS = [60, 180, 300, 600, 1800];

/** 作用域可选项 */
const MODE_OPTIONS: Array<{ value: GitAutofetchMode; labelKey: string }> = [
	{ value: 'off', labelKey: 'settings.git.autofetchOff' },
	{ value: 'all', labelKey: 'settings.git.autofetchAll' },
	{ value: 'current', labelKey: 'settings.git.autofetchCurrent' },
];

/** 源代码管理设置面板组件 */
export function SettingsGitPanel({ workspaceOpen }: SettingsGitPanelProps) {
	const { t } = useI18n();
	const [config, setConfig] = useState<GitAutofetchConfig>(() => readAutofetchConfig());

	// 面板挂载时重新读取持久化配置，避免与其他窗口的改动不一致
	useEffect(() => {
		setConfig(readAutofetchConfig());
	}, []);

	/** 更新作用域并立即持久化 */
	const handleModeChange = useCallback((value: string) => {
		setConfig((prev) => {
			const mode = MODE_OPTIONS.some((o) => o.value === value)
				? (value as GitAutofetchMode)
				: prev.mode;
			const next = { ...prev, mode };
			writeAutofetchConfig(next);
			return next;
		});
	}, []);

	/** 更新抓取周期并立即持久化 */
	const handleIntervalChange = useCallback((value: string) => {
		setConfig((prev) => {
			const sec = Number.parseInt(value, 10);
			const next = {
				...prev,
				intervalSec:
					Number.isFinite(sec) && sec >= MIN_AUTOFETCH_INTERVAL_SEC ? sec : prev.intervalSec,
			};
			writeAutofetchConfig(next);
			return next;
		});
	}, []);

	// 自定义周期（不在预设列表）时补入选项，避免 Select 显示空值
	const intervalOptions = useMemo(() => {
		const values = INTERVAL_OPTIONS.includes(config.intervalSec)
			? INTERVAL_OPTIONS
			: [...INTERVAL_OPTIONS, config.intervalSec].sort((a, b) => a - b);
		return values.map((sec) => ({
			value: String(sec),
			label: t('settings.git.autofetchIntervalValue', { sec }),
		}));
	}, [config.intervalSec, t]);

	const modeOptions = useMemo(
		() => MODE_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) })),
		[t]
	);

	const disabled = !workspaceOpen || config.mode === 'off';

	return (
		<div className="ref-settings-panel" data-testid="settings-git-panel">
			{/* 自动抓取：作用域与周期 */}
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.git.autofetchTitle')}</div>
				<p className="ref-settings-agent-card-desc">{t('settings.git.autofetchDesc')}</p>
				<div className="ref-settings-git-field">
					<label className="ref-settings-git-label" htmlFor="git-autofetch-mode">
						{t('settings.git.autofetchModeLabel')}
					</label>
					<VoidSelect
						id="git-autofetch-mode"
						value={config.mode}
						onChange={handleModeChange}
						options={modeOptions}
						disabled={!workspaceOpen}
						ariaLabel={t('settings.git.autofetchModeLabel')}
					/>
				</div>
				<div className="ref-settings-git-field">
					<label className="ref-settings-git-label" htmlFor="git-autofetch-interval">
						{t('settings.git.autofetchIntervalLabel')}
					</label>
					<VoidSelect
						id="git-autofetch-interval"
						value={String(config.intervalSec)}
						onChange={handleIntervalChange}
						options={intervalOptions}
						disabled={disabled}
						ariaLabel={t('settings.git.autofetchIntervalLabel')}
					/>
				</div>
				{!workspaceOpen ? (
					<p className="ref-settings-agent-card-desc" data-testid="git-autofetch-no-workspace">
						{t('settings.git.autofetchNeedsWorkspace')}
					</p>
				) : null}
			</div>
		</div>
	);
}

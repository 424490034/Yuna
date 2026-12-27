import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import type { AutoUpdateStatus } from '../../types/ipcTypes';
import { settingsOverlayConfirm } from './SettingsOverlayShells';
import { useAutoUpdateSettings } from './useAutoUpdateSettings';
import { formatBytes } from './utils/autoUpdateFormat';

type SettingsAutoUpdatePanelProps = {
	shell: NonNullable<Window['yunaShell']> | null;
};

/** app:getVersion 响应形状 */
type AppVersionInfo = {
	version?: string;
};

/** 自动更新 RPC 失败响应 */
type AutoUpdateFailure = {
	ok?: boolean;
	error?: string;
};

/** 自动更新 RPC 响应 */
type AutoUpdateResponse = AutoUpdateStatus | AutoUpdateFailure;

/** 自动更新设置面板 */
export function SettingsAutoUpdatePanel({ shell }: SettingsAutoUpdatePanelProps) {
	const { t } = useI18n();
	const [updateStatus, setUpdateStatus] = useState<AutoUpdateStatus>({ state: 'idle' });
	const [checking, setChecking] = useState(false);
	const [downloading, setDownloading] = useState(false);
	const [installing, setInstalling] = useState(false);
	const [currentVersion, setCurrentVersion] = useState('');
	const {
		enabled: autoUpdateEnabled,
		allowDifferential,
		savingField,
		saveError,
		toggleEnabled,
		toggleDifferential,
	} = useAutoUpdateSettings(shell);

	/** 检查更新在途标记（防重复触发） */
	const checkingRef = useRef(false);
	/** 下载更新在途标记（防重复触发） */
	const downloadingRef = useRef(false);
	/** 安装在途标记（防重复触发） */
	const installingRef = useRef(false);

	/** 将更新 RPC 错误转为本地化可读文案 */
	const describeUpdateError = useCallback(
		(error?: string): string => {
			if (error === 'update-service-unreachable') {
				return t('settings.autoUpdate.serviceUnreachable');
			}
			if (error === 'update-not-ready') {
				return t('settings.autoUpdate.notReady');
			}
			return error || t('settings.autoUpdate.error');
		},
		[t],
	);

	/** 获取当前应用版本 */
	useEffect(() => {
		if (!shell) return;
		shell
			.invoke('app:getVersion')
			.then((r) => {
				setCurrentVersion((r as AppVersionInfo | null)?.version ?? '');
			})
			.catch(() => {
				/* 版本读取失败不阻断更新操作 */
			});
	}, [shell]);

	/** 订阅自动更新状态推送并同步加载态 */
	useEffect(() => {
		if (!shell) return;
		const unsubscribe = shell.subscribeAutoUpdateStatus?.((status) => {
			setUpdateStatus(status);
			if (status.state !== 'checking') {
				setChecking(false);
			}
			if (status.state !== 'downloading') {
				setDownloading(false);
			}
			if (status.state === 'error') {
				setInstalling(false);
			}
		});
		return () => unsubscribe?.();
	}, [shell]);

	/** 拉取初始更新状态 */
	useEffect(() => {
		if (!shell) return;
		shell
			.invoke('auto-update:get-status')
			.then((r) => {
				const status = r as AutoUpdateResponse | null;
				if (status && 'state' in status && typeof status.state === 'string') {
					setUpdateStatus(status);
				} else {
					setUpdateStatus({
						state: 'error',
						message: describeUpdateError(status && 'error' in status ? status.error : undefined),
					});
				}
			})
			.catch((error: unknown) => {
				setUpdateStatus({
					state: 'error',
					message: describeUpdateError(error instanceof Error ? error.message : undefined),
				});
			});
	}, [describeUpdateError, shell]);

	/** 检查更新（在途禁用，结果按状态渲染） */
	const handleCheckForUpdates = useCallback(async () => {
		if (!shell || checkingRef.current) return;
		checkingRef.current = true;
		setChecking(true);
		try {
			const status = (await shell.invoke('auto-update:check')) as AutoUpdateResponse | null;
			if (status && 'state' in status && typeof status.state === 'string') {
				setUpdateStatus(status);
			} else {
				setUpdateStatus({
					state: 'error',
					message: describeUpdateError(status && 'error' in status ? status.error : undefined),
				});
			}
		} catch (e) {
			setUpdateStatus({
				state: 'error',
				message: describeUpdateError(e instanceof Error ? e.message : undefined),
			});
		} finally {
			checkingRef.current = false;
			setChecking(false);
		}
	}, [describeUpdateError, shell]);

	/** 下载更新（在途禁用，失败展示错误卡片） */
	const handleDownloadUpdate = useCallback(async () => {
		if (!shell || downloadingRef.current) return;
		downloadingRef.current = true;
		setDownloading(true);
		try {
			const result = (await shell.invoke('auto-update:download')) as {
				ok?: boolean;
				error?: string;
			} | null;
			if (result && result.ok === false) {
				setUpdateStatus({ state: 'error', message: describeUpdateError(result.error) });
			}
		} catch (e) {
			setUpdateStatus({
				state: 'error',
				message: describeUpdateError(e instanceof Error ? e.message : undefined),
			});
		} finally {
			downloadingRef.current = false;
			setDownloading(false);
		}
	}, [describeUpdateError, shell]);

	/** 安装已下载更新并重启（在途禁用） */
	const handleInstallUpdate = useCallback(async () => {
		if (!shell || installingRef.current) return;
		installingRef.current = true;
		setInstalling(true);
		try {
			const result = (await shell.invoke('auto-update:install')) as {
				ok?: boolean;
				error?: string;
			} | null;
			if (result && result.ok === false) {
				setUpdateStatus({ state: 'error', message: describeUpdateError(result.error) });
			}
		} catch (e) {
			setUpdateStatus({
				state: 'error',
				message: describeUpdateError(e instanceof Error ? e.message : undefined),
			});
		} finally {
			installingRef.current = false;
			setInstalling(false);
		}
	}, [describeUpdateError, shell]);

	/** 二次确认后安装已下载更新 */
	const handleConfirmInstall = useCallback(() => {
		// info 安装更新会重启应用，先二次确认
		settingsOverlayConfirm({
			title: t('settings.autoUpdate.restartNow'),
			danger: true,
			onOk: handleInstallUpdate,
		});
	}, [handleInstallUpdate, t]);

	/** 版本卡片状态描述（区分「不支持自动更新」与「已是最新版本」） */
	const statusSummary = useMemo(() => {
		switch (updateStatus.state) {
			case 'checking':
				return t('settings.autoUpdate.checking');
			case 'not-available':
				return updateStatus.reason === 'unsupported'
					? t('settings.autoUpdate.notAvailable')
					: t('settings.autoUpdate.upToDate');
			/* 详情卡片已展示完整状态，版本卡片不再重复文案 */
			case 'available':
			case 'downloading':
			case 'paused':
			case 'downloaded':
			case 'error':
				return '';
			default:
				return t('settings.autoUpdate.lastCheck');
		}
	}, [t, updateStatus]);

	/** 设置保存在途时禁用开关 */
	const settingsBusy = savingField !== null;

	return (
		<div className="ref-settings-panel">
			<p className="ref-settings-lead">{t('settings.autoUpdate.lead')}</p>

			{/* 版本信息 */}
			<h2 className="ref-settings-subhead">{t('settings.autoUpdate.currentVersion')}</h2>
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">Yuna v{currentVersion}</div>
						{statusSummary && <p className="ref-settings-agent-card-desc">{statusSummary}</p>}
					</div>
					<button
						type="button"
						className="ref-settings-add-model"
						onClick={handleCheckForUpdates}
						disabled={checking || !autoUpdateEnabled || settingsBusy}
						aria-busy={checking}
					>
						{checking ? t('settings.autoUpdate.checking') : t('settings.autoUpdate.checkForUpdates')}
					</button>
				</div>
			</div>

			{/* 更新状态详情 */}
			{updateStatus.state === 'available' && (
				<div className="ref-settings-agent-card ref-settings-b1b-row-gap-lg">
					<div className="ref-settings-agent-card-row">
						<div className="ref-settings-b1b-flex-col">
							<div className="ref-settings-agent-card-title">
								{t('settings.autoUpdate.availableVersion', { version: updateStatus.info.version })}
							</div>
							{updateStatus.info.releaseNotes && (
								<p className="ref-settings-agent-card-desc ref-settings-b1b-release-notes">
									{updateStatus.info.releaseNotes}
								</p>
							)}
							<div className="ref-settings-b1b-actions">
								<button
									type="button"
									className="ref-settings-add-model"
									onClick={handleDownloadUpdate}
									disabled={downloading || settingsBusy}
									aria-busy={downloading}
								>
									{downloading ? t('settings.autoUpdate.downloading') : t('settings.autoUpdate.downloadNow')}
								</button>
							</div>
						</div>
					</div>
				</div>
			)}

			{updateStatus.state === 'downloading' && (
				<div className="ref-settings-agent-card ref-settings-b1b-row-gap-lg">
					<div className="ref-settings-agent-card-row">
						<div className="ref-settings-b1b-flex-col">
							<div className="ref-settings-agent-card-title">
								{t('settings.autoUpdate.downloading')} {updateStatus.progress.percent.toFixed(1)}%
							</div>
							<div className="ref-settings-b1b-progress">
								<div className="ref-settings-b1b-progress-track">
									<div
										className="ref-settings-b1b-progress-bar"
										style={{ width: `${updateStatus.progress.percent}%` }}
									/>
								</div>
							</div>
							<p className="ref-settings-agent-card-desc">
								{formatBytes(updateStatus.progress.transferred)} / {formatBytes(updateStatus.progress.total)}
								{updateStatus.progress.bytesPerSecond > 0 && (
									<span className="ref-settings-b1b-rate">
										({formatBytes(updateStatus.progress.bytesPerSecond)}/s)
									</span>
								)}
							</p>
						</div>
					</div>
				</div>
			)}

			{updateStatus.state === 'paused' && (
				<div className="ref-settings-agent-card ref-settings-b1b-row-gap-lg">
					<div className="ref-settings-agent-card-row">
						<div className="ref-settings-b1b-flex-col">
							<div className="ref-settings-agent-card-title">
								{t('settings.autoUpdate.paused')} {updateStatus.progress.percent.toFixed(1)}%
							</div>
							<p className="ref-settings-agent-card-desc">
								{t('settings.autoUpdate.pausedHint')}
							</p>
						</div>
					</div>
				</div>
			)}

			{updateStatus.state === 'downloaded' && (
				<div className="ref-settings-agent-card ref-settings-b1b-row-gap-lg">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title">{t('settings.autoUpdate.downloaded')}</div>
							<p className="ref-settings-agent-card-desc">{t('settings.autoUpdate.restartHint')}</p>
							<div className="ref-settings-b1b-actions">
								<button
									type="button"
									className="ref-settings-add-model"
									onClick={handleConfirmInstall}
									disabled={installing}
									aria-busy={installing}
								>
									{installing ? t('settings.autoUpdate.restarting') : t('settings.autoUpdate.restartNow')}
								</button>
							</div>
						</div>
					</div>
				</div>
			)}

			{updateStatus.state === 'error' && (
				<div className="ref-settings-agent-card ref-settings-b1b-row-gap-lg">
					<div className="ref-settings-agent-card-row">
						<div>
							<div className="ref-settings-agent-card-title ref-settings-b1b-error-title">
								{t('settings.autoUpdate.error')}
							</div>
							<p className="ref-settings-agent-card-desc">{updateStatus.message}</p>
						</div>
					</div>
				</div>
			)}

			{/* 更新设置 */}
			<h2 className="ref-settings-subhead">{t('settings.autoUpdate.updateSettings')}</h2>
			{saveError && (
				<p className="ref-settings-agent-card-desc ref-settings-b1b-error-title" role="alert">
					{saveError}
				</p>
			)}
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-row">
					<div>
						<div className="ref-settings-agent-card-title">
							{t('settings.autoUpdate.enableAutoUpdate')}
						</div>
						<p className="ref-settings-agent-card-desc">
							{t('settings.autoUpdate.enableAutoUpdateDesc')}
						</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${autoUpdateEnabled ? 'is-on' : ''} ${
							settingsBusy ? 'ref-settings-b1b-toggle-dim' : ''
						}`}
						role="switch"
						aria-checked={autoUpdateEnabled}
						aria-busy={savingField === 'enabled'}
						aria-label={t('settings.autoUpdate.enableAutoUpdate')}
						onClick={toggleEnabled}
						disabled={settingsBusy}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>

				<div className="ref-settings-agent-card-row ref-settings-b1b-row-gap-lg">
					<div>
						<div className="ref-settings-agent-card-title">
							{t('settings.autoUpdate.allowDifferential')}
						</div>
						<p className="ref-settings-agent-card-desc">
							{t('settings.autoUpdate.allowDifferentialDesc')}
						</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${allowDifferential ? 'is-on' : ''} ${
							autoUpdateEnabled ? '' : 'ref-settings-b1b-toggle-dim'
						}`}
						role="switch"
						aria-checked={allowDifferential}
						aria-busy={savingField === 'allowDifferential'}
						aria-label={t('settings.autoUpdate.allowDifferential')}
						onClick={toggleDifferential}
						disabled={!autoUpdateEnabled || settingsBusy}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>
			</div>
		</div>
	);
}

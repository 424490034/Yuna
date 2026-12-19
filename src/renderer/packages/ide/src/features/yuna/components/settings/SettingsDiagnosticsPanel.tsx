import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { SettingsDiagnosticsPerfSection } from './SettingsDiagnosticsPerfSection';
import { settingsOverlayConfirm } from './SettingsOverlayShells';

type ShellApi = NonNullable<Window['yunaShell']>;

type Props = {
	shell: ShellApi | null;
};

/** 诊断状态（主进程 prefixDump:getStatus 返回） */
type DiagnosticsStatus = {
	ok?: boolean;
	enabled?: boolean;
	dir?: string;
	files?: number;
	bytes?: number;
	threads?: number;
};

/** 字节量人性化展示（KB/MB） */
function formatBytes(n: number): string {
	if (!Number.isFinite(n) || n <= 0) {
		return '0 B';
	}
	if (n < 1024) {
		return `${n} B`;
	}
	if (n < 1024 * 1024) {
		return `${(n / 1024).toFixed(1)} KB`;
	}
	return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 诊断与帮助设置面板（请求前缀快照/wire 落盘）：
 * 开启前需选择存放文件夹；开启后请求快照持续写入，用户可将该文件夹整体提供给支持排错。
 * 与「统计与用量」相同交互模式（开关 → 选目录 → 持久化 settings.diagnostics）。
 */
export function SettingsDiagnosticsPanel({ shell }: Props) {
	const { t } = useI18n();
	const [enabled, setEnabled] = useState(false);
	const [dir, setDir] = useState('');
	const [status, setStatus] = useState<DiagnosticsStatus | null>(null);
	const [selectDirBeforeEnableHint, setSelectDirBeforeEnableHint] = useState(false);
	const [busy, setBusy] = useState(false);

	const loadStatus = useCallback(async () => {
		if (!shell) {
			return;
		}
		try {
			const s = (await shell.invoke('settings:get')) as {
				diagnostics?: { prefixDumpEnabled?: boolean; prefixDumpDir?: string | null };
			};
			setEnabled(s.diagnostics?.prefixDumpEnabled === true);
			setDir(typeof s.diagnostics?.prefixDumpDir === 'string' ? s.diagnostics.prefixDumpDir : '');
			const st = (await shell.invoke('prefixDump:getStatus')) as DiagnosticsStatus;
			setStatus(st);
		} catch {
			/* ignore */
		}
	}, [shell]);

	useEffect(() => {
		void loadStatus();
	}, [loadStatus]);

	const pickDir = useCallback(async () => {
		if (!shell) {
			return;
		}
		try {
			const r = (await shell.invoke('prefixDump:pickDirectory')) as { ok?: boolean; path?: string };
			if (r?.ok && r.path) {
				await shell.invoke('settings:set', {
					diagnostics: {
						prefixDumpEnabled: enabled,
						prefixDumpDir: r.path,
					},
				});
				setSelectDirBeforeEnableHint(false);
				await loadStatus();
			}
		} catch {
			/* ignore */
		}
	}, [shell, enabled, loadStatus]);

	const onToggleEnabled = useCallback(
		async (next: boolean) => {
			if (!shell) {
				return;
			}
			const trimmed = dir.trim();
			if (next && !trimmed) {
				setSelectDirBeforeEnableHint(true);
				return;
			}
			setSelectDirBeforeEnableHint(false);
			setBusy(true);
			try {
				await shell.invoke('settings:set', {
					diagnostics: {
						prefixDumpEnabled: next,
						prefixDumpDir: trimmed || null,
					},
				});
				setEnabled(next);
				await loadStatus();
			} catch {
				/* ignore */
			} finally {
				setBusy(false);
			}
		},
		[shell, dir, loadStatus],
	);

	const clearRecords = useCallback(async () => {
		if (!shell) {
			return;
		}
		setBusy(true);
		try {
			await shell.invoke('prefixDump:clear');
			await loadStatus();
		} catch {
			/* ignore */
		} finally {
			setBusy(false);
		}
	}, [shell, loadStatus]);

	/** 清空记录前二次确认：破坏性操作走统一确认框 */
	const confirmClearRecords = useCallback(() => {
		settingsOverlayConfirm({
			title: t('settings.diagnostics.clear'),
			okText: t('settings.diagnostics.clear'),
			danger: true,
			onOk: clearRecords,
		});
	}, [clearRecords, t]);

	return (
		<div className="ref-settings-panel ref-settings-diagnostics" data-testid="settings-diagnostics-panel">
			<p className="ref-settings-lead">{t('settings.diagnostics.lead')}</p>

			<section className="ref-settings-usage-setup" aria-label={t('settings.diagnostics.enableToggle')}>
				<label className="ref-settings-usage-enable-row">
					<input
						type="checkbox"
						checked={enabled}
						disabled={busy}
						onChange={(e) => void onToggleEnabled(e.target.checked)}
					/>
					<span>{t('settings.diagnostics.enableToggle')}</span>
				</label>
				<div className="ref-settings-usage-dir-row">
					<span className="ref-settings-usage-dir-label">{t('settings.diagnostics.dataDirLabel')}</span>
					<code className="ref-settings-usage-dir-path">{dir.trim() || t('settings.usage.none')}</code>
					<button type="button" className="ref-settings-usage-pick-dir" onClick={() => void pickDir()}>
						{t('settings.diagnostics.pickDataDir')}
					</button>
				</div>
				<p className="ref-settings-usage-muted ref-settings-usage-file-hint">
					{t('settings.diagnostics.fileHint')}
				</p>
				{selectDirBeforeEnableHint ? (
					<p className="ref-settings-usage-warn">{t('settings.usage.selectDirBeforeEnable')}</p>
				) : null}
				{enabled && !dir.trim() ? (
					<p className="ref-settings-usage-warn">{t('settings.usage.needDirectory')}</p>
				) : null}
				{!enabled ? <p className="ref-settings-usage-muted">{t('settings.diagnostics.disabledState')}</p> : null}
			</section>

			{enabled && dir.trim() ? (
				<section className="ref-settings-usage-section" aria-label={t('settings.diagnostics.recordsTitle')}>
					<h2 className="ref-settings-usage-h2">{t('settings.diagnostics.recordsTitle')}</h2>
					<p className="ref-settings-usage-muted">
						{t('settings.diagnostics.recordsMeta', {
							files: String(status?.files ?? 0),
							size: formatBytes(status?.bytes ?? 0),
							threads: String(status?.threads ?? 0),
						})}
					</p>
					<div className="ref-settings-usage-toolbar">
						<button type="button" className="ref-settings-usage-refresh" onClick={() => void loadStatus()} disabled={busy}>
							{t('settings.diagnostics.reload')}
						</button>
						<button type="button" className="ref-settings-usage-pick-dir" onClick={confirmClearRecords} disabled={busy}>
							{t('settings.diagnostics.clear')}
						</button>
					</div>
					<p className="ref-settings-usage-muted ref-settings-usage-file-hint">
						{t('settings.diagnostics.reportHint')}
					</p>
				</section>
			) : null}

			<SettingsDiagnosticsPerfSection />
		</div>
	);
}

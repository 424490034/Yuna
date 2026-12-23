/**
 * 人设配置：角色卡预览、导出与转手动模式。
 */
import { useCallback, useEffect, useState } from 'react';
import type { PersonaCardSummary } from '../../../../../../../../../shared/ide/personaSettings';
import { useI18n } from '../../../../../../../agent-chat/src/i18n';
import { settingsOverlayConfirm } from '../../../../../../../agent-chat/src/components/settings/SettingsOverlayShells';

interface Props {
	/** yunaShell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 人设标识 */
	personaId: string;
	/** 人设变更（刷新列表） */
	onChanged: () => void;
}

/** 卡预览响应 */
type PreviewResponse = {
	ok?: boolean;
	preview?: { summary: PersonaCardSummary } | null;
};

/**
 * 角色卡配置卡
 */
export function PersonaCardSection({ shell, personaId, onChanged }: Props) {
	const { t } = useI18n();
	const [summary, setSummary] = useState<PersonaCardSummary | null>(null);
	const [loading, setLoading] = useState(false);
	const [busy, setBusy] = useState('');

	/** 读取卡预览 */
	const load = useCallback(async () => {
		if (!shell || !personaId) {
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('settings:agentPersonaReadCard', {
				id: personaId,
			})) as PreviewResponse | undefined;
			setSummary(result?.ok && result.preview ? result.preview.summary : null);
		} catch {
			setSummary(null);
		} finally {
			setLoading(false);
		}
	}, [shell, personaId]);

	useEffect(() => {
		void load();
	}, [load]);

	/** 导出角色卡 */
	const handleExport = useCallback(
		async (format: 'original' | 'json') => {
			if (!shell || busy) {
				return;
			}
			setBusy(`export:${format}`);
			try {
				const result = (await shell.invoke('settings:agentPersonaExportCard', {
					id: personaId,
					format,
				})) as { ok?: boolean; fileName?: string; bytesBase64?: string } | undefined;
				if (result?.ok && result.fileName && result.bytesBase64) {
					const binary = atob(result.bytesBase64);
					const bytes = new Uint8Array(binary.length);
					for (let i = 0; i < binary.length; i += 1) {
						bytes[i] = binary.charCodeAt(i);
					}
					const blob = new Blob([bytes]);
					const url = URL.createObjectURL(blob);
					const anchor = document.createElement('a');
					anchor.href = url;
					anchor.download = result.fileName;
					anchor.click();
					URL.revokeObjectURL(url);
				}
			} catch {
				/* 导出失败保持当前状态 */
			} finally {
				setBusy('');
			}
		},
		[shell, busy, personaId],
	);

	/** 转为手动模式（确认弹窗挂当前窗口容器，避免阻塞渲染进程） */
	const handleConvert = useCallback(async () => {
		if (!shell || busy) {
			return;
		}
		settingsOverlayConfirm({
			title: t('persona.cardConvertConfirm'),
			okText: t('persona.cardConvertManual'),
			cancelText: t('common.cancel'),
			onOk: async () => {
				setBusy('convert');
				try {
					const result = (await shell.invoke('settings:agentPersonaConvertToManual', {
						id: personaId,
					})) as { ok?: boolean } | undefined;
					if (result?.ok) {
						onChanged();
						await load();
					}
				} catch {
					/* 切换失败保持卡模式 */
				} finally {
					setBusy('');
				}
			},
		});
	}, [shell, busy, personaId, onChanged, load, t]);

	if (loading) {
		return (
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('persona.cardTitle')}</div>
				<p className="ref-settings-agent-card-desc">{t('persona.loading')}</p>
			</div>
		);
	}
	if (!summary) {
		return (
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('persona.cardTitle')}</div>
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
					{t('persona.cardModeHint')}
				</p>
			</div>
		);
	}
	return (
		<div className="ref-settings-agent-card">
			<div className="ref-settings-agent-card-title">{t('persona.cardTitle')}</div>
			<div className="ref-persona-row-meta">
				<span className="ref-persona-badge">{summary.name}</span>
				<span className="ref-persona-badge">
					{t(`persona.cardContainer.${summary.container}`)}
				</span>
				{summary.hasWorldBook ? (
					<span className="ref-persona-badge">
						{t('persona.cardWorldBook', { count: String(summary.worldBookEntries) })}
					</span>
				) : null}
				<span className="ref-persona-badge">
					{t('persona.cardGreetings', { count: String(summary.greetingCount) })}
				</span>
			</div>
			{summary.description ? (
				<p className="ref-settings-agent-card-desc ref-settings-a-desc-block">
					{summary.description}
				</p>
			) : null}
			{summary.tags.length > 0 ? (
				<div className="ref-persona-row-meta">
					{summary.tags.map((tag) => (
						<span className="ref-persona-badge" key={tag}>
							{tag}
						</span>
					))}
				</div>
			) : null}
			<div className="ref-persona-toolbar">
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={busy !== ''}
					onClick={() => void handleExport('original')}
				>
					{busy === 'export:original' ? t('persona.loading') : t('persona.cardExportOriginal')}
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={busy !== ''}
					onClick={() => void handleExport('json')}
				>
					{busy === 'export:json' ? t('persona.loading') : t('persona.cardExportJson')}
				</button>
				<button
					type="button"
					className="ref-settings-agent-new-btn"
					disabled={busy !== ''}
					onClick={() => void handleConvert()}
				>
					{busy === 'convert' ? t('persona.loading') : t('persona.cardConvertManual')}
				</button>
			</div>
		</div>
	);
}

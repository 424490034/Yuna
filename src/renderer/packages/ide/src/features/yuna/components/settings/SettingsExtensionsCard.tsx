/**
 * SettingsExtensionsCard — 语言服务面板内的「扩展」设置区块（P6-1）。
 *
 * 归口三项设置（落 `editor.extensions.*`，见主进程 extHostSettings）：
 * - 扩展总开关：关闭后宿主不注册任何已安装扩展；
 * - `*` 启动激活开关：默认关，仅打开语言文件/执行命令时激活；
 * - 市场源地址：默认 Open VSX 官方源，可改自建镜像。
 *
 * 另含「从 VS Code 同步扩展」区块（P9-1，见 SettingsExtensionsSyncSection）。
 * 已安装扩展的启停/卸载在「扩展」视图内完成，此处不重复列表，只做设置归口。
 */
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import * as S from './SettingsLanguageServersPanel.styles';
import { SettingsExtensionsSyncSection } from './SettingsExtensionsSyncSection';
import { getHostSettings, setHostSettings } from '../../extensions/extensionsClient';
import type { ExtHostSettings } from '../../extensions/extensionsClient';

/** 把错误转成可展示文案 */
function errorTextOf(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

export function SettingsExtensionsCard() {
	const { t } = useI18n();
	const [settings, setSettings] = useState<ExtHostSettings | null>(null);
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [saved, setSaved] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// info 市场源输入框草稿（与已保存值分离，便于「保存」按钮语义）
	const [marketplaceDraft, setMarketplaceDraft] = useState('');

	/** 拉取宿主设置（失败保留上次结果并提示） */
	const refresh = useCallback(async () => {
		setLoading(true);
		try {
			const next = await getHostSettings();
			setSettings(next);
			setMarketplaceDraft(next.marketplaceUrl);
			setError(null);
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void refresh();
	}, [refresh]);

	/** 写入设置补丁并回填生效值 */
	const apply = useCallback(async (patch: Partial<ExtHostSettings>) => {
		setBusy(true);
		setError(null);
		try {
			const next = await setHostSettings(patch);
			setSettings(next);
			setMarketplaceDraft(next.marketplaceUrl);
			setSaved(true);
		} catch (err) {
			setError(errorTextOf(err));
		} finally {
			setBusy(false);
		}
	}, []);

	useEffect(() => {
		if (!saved) {
			return undefined;
		}
		const timer = window.setTimeout(() => setSaved(false), 1500);
		return () => window.clearTimeout(timer);
	}, [saved]);

	return (
		<S.Card data-testid="settings-extensions-card" aria-busy={busy}>
			<S.CardHead>
				<S.Title>{t('extensions.title')}</S.Title>
				{busy ? (
					<S.Muted>{t('extensions.host.saving')}</S.Muted>
				) : saved ? (
					<S.Muted>{t('extensions.host.saved')}</S.Muted>
				) : null}
			</S.CardHead>
			{error ? <S.ErrorText>{error}</S.ErrorText> : null}
			{loading && !settings ? (
				<S.Muted>{t('extensions.loading')}</S.Muted>
			) : (
				<>
					<S.SwitchRow>
						<input
							type="checkbox"
							checked={settings?.enabled ?? true}
							disabled={busy || !settings}
							onChange={(event) => void apply({ enabled: event.target.checked })}
						/>
						<span>{t('extensions.host.enable')}</span>
						<S.SwitchHint>{t('extensions.host.enableHint')}</S.SwitchHint>
					</S.SwitchRow>
					<S.SwitchRow>
						<input
							type="checkbox"
							checked={settings?.activateOnStartup ?? false}
							disabled={busy || !settings}
							onChange={(event) => void apply({ activateOnStartup: event.target.checked })}
						/>
						<span>{t('extensions.host.activateOnStartup')}</span>
						<S.SwitchHint>{t('extensions.host.activateOnStartupHint')}</S.SwitchHint>
					</S.SwitchRow>
					<S.SwitchRow>
						<input
							type="checkbox"
							checked={settings?.proposedApi === 'all'}
							disabled={busy || !settings}
							onChange={(event) => void apply({ proposedApi: event.target.checked ? 'all' : 'off' })}
						/>
						<span>{t('extensions.host.proposedApi')}</span>
						<S.SwitchHint>{t('extensions.host.proposedApiHint')}</S.SwitchHint>
					</S.SwitchRow>
					<S.SettingRow>
						<S.Meta>{t('extensions.host.marketplaceUrl')}</S.Meta>
						<S.TextInput
							type="text"
							aria-label={t('extensions.host.marketplaceUrl')}
							value={marketplaceDraft}
							disabled={busy || !settings}
							onChange={(event) => setMarketplaceDraft(event.target.value)}
						/>
						<S.Muted>{t('extensions.host.marketplaceUrlHint')}</S.Muted>
						<S.Actions>
							<S.Button
								type="button"
								$variant="primary"
								disabled={busy || !settings || marketplaceDraft === settings.marketplaceUrl}
								aria-busy={busy}
								onClick={() => void apply({ marketplaceUrl: marketplaceDraft })}
							>
								{busy ? t('extensions.host.saving') : t('extensions.host.save')}
							</S.Button>
						</S.Actions>
					</S.SettingRow>
					<SettingsExtensionsSyncSection />
				</>
			)}
		</S.Card>
	);
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { BrowserFingerprintEditorFields } from './SettingsBrowserFingerprintEditor';
import { SettingsOverlayDrawer } from './SettingsOverlayShells';
import {
	applyBrowserFingerprintPatch,
	BROWSER_SIDEBAR_CONFIG_SYNC_EVENT,
	DEFAULT_BROWSER_SIDEBAR_CONFIG,
	normalizeBrowserFingerprintSpoof,
	normalizeBrowserSidebarConfig,
	parseBrowserExtraHeadersText,
	type BrowserFingerprintSpoofSettings,
	type BrowserSidebarSettingsConfig,
} from '../../utils/browserSidebarConfig';

type ShellApi = NonNullable<Window['yunaShell']>;

function serializeBrowserConfig(c: BrowserSidebarSettingsConfig): string {
	return JSON.stringify(normalizeBrowserSidebarConfig(c));
}

type Props = {
	shell: ShellApi | null;
};

export function SettingsBrowserPanel({ shell }: Props) {
	const { t } = useI18n();
	const [draft, setDraft] = useState<BrowserSidebarSettingsConfig>(DEFAULT_BROWSER_SIDEBAR_CONFIG);
	const [loaded, setLoaded] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// info 指纹编辑抽屉开关（关闭即丢弃未保存草稿）
	const [fingerprintOpen, setFingerprintOpen] = useState(false);
	const [modalFingerprint, setModalFingerprint] = useState<BrowserFingerprintSpoofSettings>({});

	const draftRef = useRef(draft);
	draftRef.current = draft;

	const patchModalFingerprint = useCallback(
		(patch: Partial<Record<keyof BrowserFingerprintSpoofSettings, string | number | boolean | undefined>>) => {
			setModalFingerprint((cur) => applyBrowserFingerprintPatch(cur, patch));
		},
		[]
	);

	const openFingerprintModal = useCallback(() => {
		setModalFingerprint(normalizeBrowserFingerprintSpoof(draftRef.current.fingerprint));
		setFingerprintOpen(true);
	}, []);

	const closeFingerprintModal = useCallback(() => {
		setFingerprintOpen(false);
	}, []);

	const saveFingerprintModal = useCallback(() => {
		const next = normalizeBrowserFingerprintSpoof(modalFingerprint);
		setDraft((prev) => ({ ...prev, fingerprint: next }));
		setFingerprintOpen(false);
	}, [modalFingerprint]);

	const resetFingerprintModalDefaults = useCallback(() => {
		setModalFingerprint({});
	}, []);

	const fingerprintOverrideCount = useMemo(
		() => Object.keys(normalizeBrowserFingerprintSpoof(draft.fingerprint)).length,
		[draft.fingerprint]
	);

	const lastPersistedSerialized = useRef<string>('');
	// info 防抖窗口内是否还有未写完的草稿
	const hasPendingPersistRef = useRef(false);

	const load = useCallback(async () => {
		if (!shell) {
			const next = DEFAULT_BROWSER_SIDEBAR_CONFIG;
			setDraft(next);
			lastPersistedSerialized.current = serializeBrowserConfig(next);
			setLoaded(true);
			return;
		}
		try {
			const payload = (await shell.invoke('browser:getConfig')) as {
				ok?: boolean;
				config?: Partial<BrowserSidebarSettingsConfig>;
			};
			const next = payload?.ok && payload.config ? normalizeBrowserSidebarConfig(payload.config) : DEFAULT_BROWSER_SIDEBAR_CONFIG;
			setDraft(next);
			lastPersistedSerialized.current = serializeBrowserConfig(next);
		} catch {
			const next = DEFAULT_BROWSER_SIDEBAR_CONFIG;
			setDraft(next);
			lastPersistedSerialized.current = serializeBrowserConfig(next);
		} finally {
			setLoaded(true);
		}
	}, [shell]);

	useEffect(() => {
		void load();
	}, [load]);

	const persistIfNeeded = useCallback(async () => {
		const current = draftRef.current;
		const serialized = serializeBrowserConfig(current);
		if (serialized === lastPersistedSerialized.current) {
			return;
		}

		const parsedHeaders = parseBrowserExtraHeadersText(current.extraHeadersText);
		if (!parsedHeaders.ok) {
			setError(t('app.browserHeaderFormatError', { line: String(parsedHeaders.line) }));
			return;
		}
		if (current.proxyMode === 'custom' && !current.proxyRules.trim()) {
			setError(t('app.browserProxyRulesRequired'));
			return;
		}

		setSaving(true);
		setError(null);
		try {
			const nextConfig = normalizeBrowserSidebarConfig(current);
			if (shell) {
				const payload = (await shell.invoke('browser:setConfig', nextConfig)) as {
					ok?: boolean;
					error?: string;
					line?: number;
					config?: Partial<BrowserSidebarSettingsConfig>;
					defaultUserAgent?: string;
				};
				if (!payload?.ok) {
					if (payload?.error === 'invalid-header-line' && payload.line) {
						setError(t('app.browserHeaderFormatError', { line: String(payload.line) }));
					} else if (payload?.error === 'proxy-rules-required') {
						setError(t('app.browserProxyRulesRequired'));
					} else {
						setError(t('app.browserLoadFailed'));
					}
					return;
				}
				const applied = normalizeBrowserSidebarConfig(payload.config ?? nextConfig);
				setDraft(applied);
				lastPersistedSerialized.current = serializeBrowserConfig(applied);
				window.dispatchEvent(
					new CustomEvent(BROWSER_SIDEBAR_CONFIG_SYNC_EVENT, {
						detail: {
							config: applied,
							defaultUserAgent: String(payload.defaultUserAgent ?? ''),
						},
					})
				);
			} else {
				setDraft(nextConfig);
				lastPersistedSerialized.current = serializeBrowserConfig(nextConfig);
			}
		} finally {
			setSaving(false);
		}
	}, [shell, t]);

	useEffect(() => {
		if (!loaded) {
			return;
		}
		const debounceMs = 500;
		hasPendingPersistRef.current = true;
		const timer = window.setTimeout(() => {
			hasPendingPersistRef.current = false;
			void persistIfNeeded();
		}, debounceMs);
		return () => {
			window.clearTimeout(timer);
		};
	}, [draft, loaded, persistIfNeeded]);

	// info 关闭设置页/卸载时若仍在防抖窗口，立即补写最后一次草稿
	useEffect(
		() => () => {
			if (hasPendingPersistRef.current) {
				hasPendingPersistRef.current = false;
				void persistIfNeeded();
			}
		},
		[persistIfNeeded]
	);

	if (!loaded) {
		return (
			<div className="ref-settings-panel">
				<p className="ref-settings-proxy-hint">{t('common.loading')}</p>
			</div>
		);
	}

	return (
		<div className="ref-settings-panel ref-settings-panel--browser">
			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('settings.tab.browser')}</div>
				<p className="ref-settings-agent-card-desc">{t('settings.browser.lead')}</p>

				<div className="ref-settings-agent-card-row ref-settings-a-row-spaced">
					<div>
						<div className="ref-settings-agent-card-title">{t('app.browserBlockTrackers')}</div>
						<p className="ref-settings-agent-card-desc">{t('app.browserBlockTrackersHint')}</p>
					</div>
					<button
						type="button"
						className={`ref-settings-toggle ${draft.blockTrackers ? 'is-on' : ''}`}
						role="switch"
						aria-checked={draft.blockTrackers}
						aria-label={t('app.browserBlockTrackers')}
						onClick={() =>
							setDraft((prev) => ({
								...prev,
								blockTrackers: !prev.blockTrackers,
							}))
						}
					>
						<span className="ref-settings-toggle-knob" />
					</button>
				</div>

				<label className="ref-settings-field ref-settings-field--compact">
					<span className="ref-settings-git-label">{t('app.browserUserAgent')}</span>
					<input
						type="text"
						className="ref-settings-a-input-full"
						value={draft.userAgent}
						placeholder={t('app.browserUserAgentPlaceholder')}
						spellCheck={false}
						onChange={(event) =>
							setDraft((prev) => ({
								...prev,
								userAgent: event.target.value,
							}))
						}
					/>
				</label>

				<label className="ref-settings-field ref-settings-field--compact">
					<span className="ref-settings-git-label">{t('app.browserAcceptLanguage')}</span>
					<input
						type="text"
						className="ref-settings-a-input-full"
						value={draft.acceptLanguage}
						placeholder={t('app.browserAcceptLanguagePlaceholder')}
						spellCheck={false}
						onChange={(event) =>
							setDraft((prev) => ({
								...prev,
								acceptLanguage: event.target.value,
							}))
						}
					/>
				</label>
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('app.browserProxyMode')}</div>

				<div className="ref-settings-field ref-settings-field--card-lead ref-settings-field--compact">
					<div
						className="ref-settings-segmented ref-settings-segmented--3"
						role="radiogroup"
						aria-label={t('app.browserProxyMode')}
					>
						{(
							[
								['system', 'app.browserProxyModeSystem', 'app.browserProxyModeSystemDesc'],
								['direct', 'app.browserProxyModeDirect', 'app.browserProxyModeDirectDesc'],
								['custom', 'app.browserProxyModeCustom', 'app.browserProxyModeCustomDesc'],
							] as const
						).map(([mode, titleKey, descKey]) => {
							const active = draft.proxyMode === mode;
							return (
								<button
									key={mode}
									type="button"
									role="radio"
									aria-checked={active}
									className={`ref-settings-segment ${active ? 'is-selected' : ''}`}
									onClick={() =>
										setDraft((prev) => ({
											...prev,
											proxyMode: mode,
										}))
									}
								>
									<span className="ref-settings-segment-title">{t(titleKey)}</span>
									<span className="ref-settings-segment-desc">{t(descKey)}</span>
								</button>
							);
						})}
					</div>
				</div>

				{draft.proxyMode === 'custom' ? (
					<>
						<label className="ref-settings-field ref-settings-field--compact">
							<span className="ref-settings-git-label">{t('app.browserProxyRules')}</span>
							<input
								type="text"
								className="ref-settings-a-input-full"
								value={draft.proxyRules}
								placeholder={t('app.browserProxyRulesPlaceholder')}
								spellCheck={false}
								onChange={(event) =>
									setDraft((prev) => ({
										...prev,
										proxyRules: event.target.value,
									}))
								}
							/>
							<span className="ref-settings-field-hint">{t('app.browserProxyRulesHint')}</span>
						</label>

						<label className="ref-settings-field ref-settings-field--compact">
							<span className="ref-settings-git-label">{t('app.browserProxyBypassRules')}</span>
							<input
								type="text"
								className="ref-settings-a-input-full"
								value={draft.proxyBypassRules}
								placeholder={t('app.browserProxyBypassRulesPlaceholder')}
								spellCheck={false}
								onChange={(event) =>
									setDraft((prev) => ({
										...prev,
										proxyBypassRules: event.target.value,
									}))
								}
							/>
							<span className="ref-settings-field-hint">{t('app.browserProxyBypassRulesHint')}</span>
						</label>
					</>
				) : null}
			</div>

			<div className="ref-settings-agent-card">
				<div className="ref-settings-agent-card-title">{t('app.browserExtraHeaders')}</div>

				<label className="ref-settings-field ref-settings-field--card-lead ref-settings-field--compact">
					<textarea
						className="ref-settings-search-textarea"
						value={draft.extraHeadersText}
						placeholder={t('app.browserExtraHeadersPlaceholder')}
						spellCheck={false}
						rows={5}
						onChange={(event) =>
							setDraft((prev) => ({
								...prev,
								extraHeadersText: event.target.value,
							}))
						}
					/>
					<span className="ref-settings-field-hint">{t('app.browserExtraHeadersHint')}</span>
				</label>
			</div>

			<div className="ref-settings-agent-card" aria-labelledby="ref-browser-fp-inline-title">
				<div className="ref-settings-agent-card-row">
					<div>
						<div
							id="ref-browser-fp-inline-title"
							className="ref-settings-agent-card-title ref-browser-fp-title-row"
						>
							<span>{t('settings.browser.fingerprintCardTitle')}</span>
							{fingerprintOverrideCount > 0 ? (
								<span className="ref-browser-fp-badge" title={t('settings.browser.fingerprintBadgeTitle')}>
									{t('settings.browser.fingerprintBadge', { count: String(fingerprintOverrideCount) })}
								</span>
							) : null}
						</div>
						<p className="ref-settings-agent-card-desc">{t('settings.browser.fingerprintCardSubtitle')}</p>
					</div>
					<button type="button" className="ref-settings-agent-new-btn" onClick={openFingerprintModal}>
						{t('settings.browser.fingerprintEdit')}
					</button>
				</div>
			</div>

			{/* info 指纹编辑抽屉：复用指纹字段组件，保存后写回浏览器配置 */}
			<SettingsOverlayDrawer
				open={fingerprintOpen}
				width={560}
				title={t('settings.browser.fingerprintModalTitle')}
				onClose={closeFingerprintModal}
				footer={
					<div className="ref-browser-fp-modal-footer">
						<button
							type="button"
							className="ref-settings-agent-new-btn"
							onClick={resetFingerprintModalDefaults}
						>
							{t('settings.browser.fingerprintModalResetDefault')}
						</button>
						<button
							type="button"
							className="ref-settings-agent-new-btn ref-settings-agent-new-btn--emph"
							onClick={saveFingerprintModal}
						>
							{t('settings.browser.fingerprintModalSave')}
						</button>
					</div>
				}
			>
				<BrowserFingerprintEditorFields
					fp={modalFingerprint}
					onPatch={patchModalFingerprint}
					t={t}
				/>
			</SettingsOverlayDrawer>

			{error ? (
				<div className="ref-settings-plugins-inline-error" role="alert">
					{error}
				</div>
			) : null}

			{saving ? (
				<p className="ref-settings-proxy-hint ref-settings-browser-autosave-status" role="status" aria-live="polite">
					{t('settings.browser.saving')}
				</p>
			) : null}
		</div>
	);
}

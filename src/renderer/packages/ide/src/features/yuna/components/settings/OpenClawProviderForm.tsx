/**
 * 平台（OpenClaw）提供商新增/编辑表单
 *
 * 与主应用「模型」页写入同一数据格式（ProviderAccount）与同一数据源（openclaw.json）：
 * - 新增：预设网格（vendors 动态拉取，仅 api_key/local 类）或自定义（custom）；
 * - 编辑：预填账户配置，密钥仅展示掩码 + 替换输入；
 * - 字段沿用 openclaw：显示名称 / API 密钥 / Base URL / 模型 ID / 多模型列表 /
 *   协议（custom·ollama）/ 多模态开关。
 */
import { useCallback, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { getProviderIconUrl } from '../../utils/providerIcons';
import {
	resolveProviderIdentitySettings,
	type ProviderIdentityPreset,
	type ProviderIdentitySettings,
} from '../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../shared/ide/proxySettings';
import type { ProviderPolicySetting } from '../../types/providerPolicyTypes';
import { ModelsProviderPolicyFields } from './models/ModelsProviderPolicyFields';
import { OpenClawModelPickerField } from './OpenClawModelPickerField';
import { normalizeOpenClawModels } from '../../utils/openClawModelPickerCore';
import {
	useOpenClawModelDiscovery,
	type OpenClawModelDiscoveryShell,
} from '../../hooks/useOpenClawModelDiscovery';
import type {
	OpenClawAccountItem,
	OpenClawAccountPayload,
	OpenClawVendorItem,
} from '../../hooks/useOpenClawAccounts';

/** 保存载荷（新增走 account+apiKey，编辑走 providerId+updates+apiKey；proxyOverride/identityOverride 提交后由父组件写入覆盖层） */
export type OpenClawFormSubmit =
	| {
			mode: 'create';
			account: OpenClawAccountPayload;
			apiKey?: string;
			proxyOverride?: ProviderProxyOverride;
			identityOverride?: ProviderIdentitySettings;
	  }
	| {
			mode: 'update';
			providerId: string;
			updates: Partial<OpenClawAccountPayload>;
			apiKey?: string;
			proxyOverride?: ProviderProxyOverride;
			identityOverride?: ProviderIdentitySettings;
	  };

export interface OpenClawProviderFormProps {
	/** 平台预设清单 */
	vendors: OpenClawVendorItem[];
	/** 编辑目标账户（null=新增） */
	editing: OpenClawAccountItem | null;
	/** 提交回调（父组件执行创建/更新并反馈结果） */
	onSubmit: (payload: OpenClawFormSubmit) => Promise<void>;
	/** 密钥验证回调 */
	onValidate: (params: {
		providerId: string;
		apiKey?: string;
		baseUrl?: string;
		apiProtocol?: string;
		/** 探测用真实模型 id（优先级：模型 ID 字段 → 模型列表首项），避免假模型被端点 404 误判 */
		modelId?: string;
	}) => Promise<{ valid: boolean; error?: string }>;
	/** 编辑态初始代理覆盖（父组件覆盖层回读） */
	initialProxyOverride?: ProviderProxyOverride;
	/** 编辑态初始身份预设覆盖（父组件覆盖层回读） */
	initialIdentityOverride?: ProviderIdentitySettings;
	/** 编辑态当前策略（停用原因 / 登录风险，缺省未配置） */
	policy?: ProviderPolicySetting;
	/** 策略变更（变更即落盘，与本地抽屉语义一致） */
	onPolicyChange?: (next: ProviderPolicySetting) => void;
	/** 渲染进程 shell（模型发现走 settings:discoverProviderModels） */
	shell?: OpenClawModelDiscoveryShell | null;
	onCancel: () => void;
}

/** 协议选项（custom/ollama 可选，与 openclaw 保持一致） */
const PROTOCOL_OPTIONS = [
	'openai-completions',
	'openai-responses',
	'anthropic-messages',
] as const;

/** 判定 vendor 是否可在 IDE 表单配置（仅 api_key/local 类，纯 OAuth 预设排除） */
function isKeyConfigurableVendor(vendor: OpenClawVendorItem): boolean {
	const modes = vendor.supportedAuthModes ?? [];
	return modes.includes('api_key') || modes.includes('local');
}

export function OpenClawProviderForm({
	vendors,
	editing,
	onSubmit,
	onValidate,
	initialProxyOverride,
	initialIdentityOverride,
	policy,
	onPolicyChange,
	shell,
	onCancel,
}: OpenClawProviderFormProps) {
	const { t } = useI18n();
	const [selectedVendorId, setSelectedVendorId] = useState<string | null>(
		editing?.type ?? null,
	);
	const [label, setLabel] = useState(editing?.name ?? '');
	const [apiKey, setApiKey] = useState('');
	const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? '');
	const [modelId, setModelId] = useState(editing?.model ?? '');
	const [fallbackModels, setFallbackModels] = useState<string[]>(() =>
		normalizeOpenClawModels(editing?.fallbackModels),
	);
	const [apiProtocol, setApiProtocol] = useState(
		editing?.apiProtocol ??
			vendors.find((vendor) => vendor.id === editing?.type)?.apiProtocol ??
			'openai-completions',
	);
	const [enableVision, setEnableVision] = useState(
		(editing?.metadata?.enableVision as boolean | undefined) === true,
	);
	// info 代理覆盖（复刻手动面板：跟随全局/直连/自定义 + 自定义地址）
	const [proxyMode, setProxyMode] = useState<ProviderProxyOverride['mode']>(
		initialProxyOverride?.mode ?? 'inherit',
	);
	const [proxyUrl, setProxyUrl] = useState(initialProxyOverride?.url ?? '');
	// info 模型提供商标识覆盖（复刻手动面板：继承全局 + 6 预设）
	const [identityPreset, setIdentityPreset] = useState<ProviderIdentityPreset>(
		initialIdentityOverride?.preset ?? 'inherit',
	);
	// info custom 预设字段解析默认值：空字段回退与列表回显同口径（resolve 的 cleanToken 默认），避免两处回显不一致
	const identityCustomDefaults = useMemo(
		() => resolveProviderIdentitySettings({ preset: 'custom' }),
		[],
	);
	const [identityUserAgentProduct, setIdentityUserAgentProduct] = useState(
		initialIdentityOverride?.preset === 'custom'
			? initialIdentityOverride.userAgentProduct || identityCustomDefaults.userAgentProduct
			: '',
	);
	const [identityEntrypoint, setIdentityEntrypoint] = useState(
		initialIdentityOverride?.preset === 'custom'
			? initialIdentityOverride.entrypoint || identityCustomDefaults.entrypoint
			: '',
	);
	const [identityAppHeaderValue, setIdentityAppHeaderValue] = useState(
		initialIdentityOverride?.preset === 'custom'
			? initialIdentityOverride.appHeaderValue || identityCustomDefaults.appHeaderValue
			: '',
	);
	const [identityClientAppValue, setIdentityClientAppValue] = useState(
		initialIdentityOverride?.preset === 'custom'
			? initialIdentityOverride.clientAppValue || identityCustomDefaults.clientAppValue
			: '',
	);
	const [identityStreamIncludeUsage, setIdentityStreamIncludeUsage] = useState(
		initialIdentityOverride?.streamIncludeUsage !== false,
	);
	const [testing, setTesting] = useState(false);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [testHint, setTestHint] = useState<string | null>(null);

	const selectedVendor = useMemo(
		() => vendors.find((vendor) => vendor.id === selectedVendorId) ?? null,
		[vendors, selectedVendorId],
	);
	const addableVendors = useMemo(
		() => vendors.filter(isKeyConfigurableVendor),
		[vendors],
	);
	const showBaseUrl = selectedVendor?.showBaseUrl === true;
	const showModelId =
		selectedVendor?.showModelId === true &&
		selectedVendor?.showModelIdInDevModeOnly !== true;
	const isCustomish =
		selectedVendorId === 'custom' || selectedVendorId === 'ollama';
	const requiresKey = selectedVendor?.requiresApiKey === true;

	// info 模型列表发现：按当前 URL / API Key / 协议拉取，主模型与备选模型下拉共用
	const discoveryBaseUrl = baseUrl.trim() || selectedVendor?.defaultBaseUrl || '';
	const modelDiscovery = useOpenClawModelDiscovery({
		shell: shell ?? null,
		editingAccountId: editing?.id,
		// info 未展示地址输入的预设沿用供应商默认地址；展示地址输入时以表单值为准
		baseUrl: discoveryBaseUrl,
		apiKey,
		apiProtocol,
		requireBaseUrl: showBaseUrl && !selectedVendor?.defaultBaseUrl,
		requiresApiKey: selectedVendor?.requiresApiKey !== false,
	});

	/** 切换预设时回填默认值 */
	const handleSelectVendor = useCallback(
		(vendor: OpenClawVendorItem) => {
			setSelectedVendorId(vendor.id);
			setBaseUrl(vendor.defaultBaseUrl ?? '');
			setModelId(vendor.defaultModelId ?? '');
			setApiProtocol(vendor.apiProtocol ?? 'openai-completions');
			setError(null);
			setTestHint(null);
		},
		[],
	);

	/** 切换身份预设：切到 custom 时空字段以解析默认值种子（与列表回显口径一致） */
	const handleSelectIdentityPreset = useCallback(
		(preset: ProviderIdentityPreset) => {
			setIdentityPreset(preset);
			if (preset === 'custom') {
				setIdentityUserAgentProduct((prev) => prev || identityCustomDefaults.userAgentProduct);
				setIdentityEntrypoint((prev) => prev || identityCustomDefaults.entrypoint);
				setIdentityAppHeaderValue((prev) => prev || identityCustomDefaults.appHeaderValue);
				setIdentityClientAppValue((prev) => prev || identityCustomDefaults.clientAppValue);
			}
		},
		[identityCustomDefaults],
	);

	/** 测试密钥（新增=按预设验证；编辑=按目标账户验证；探测模型优先取表单真实模型） */
	const handleTest = useCallback(async () => {
		if (!selectedVendor) {
			return;
		}
		setTesting(true);
		setTestHint(null);
		try {
			// info 探测模型 id：模型 ID 字段优先，回落多模型列表首项（均无则不传，由后端兜底）
			const probeModelId = modelId.trim() || fallbackModels[0] || undefined;
			const result = await onValidate({
				providerId: editing?.id || selectedVendor.id,
				apiKey: apiKey.trim() || undefined,
				baseUrl: baseUrl.trim() || undefined,
				apiProtocol: isCustomish ? apiProtocol : undefined,
				modelId: probeModelId,
			});
			setTestHint(
				result.valid
					? t('settings.openclawFormTestOk')
					: result.error || t('settings.openclawFormTestFail'),
			);
		} catch (err) {
			setTestHint(String(err));
		} finally {
			setTesting(false);
		}
	}, [apiKey, apiProtocol, baseUrl, editing?.id, fallbackModels, isCustomish, modelId, onValidate, selectedVendor, t]);

	/** 提交保存（新增/编辑共用，字段校验沿用 openclaw 规则） */
	const handleSubmit = useCallback(async () => {
		if (!selectedVendor) {
			return;
		}
		const trimmedKey = apiKey.trim();
		const trimmedModelId = modelId.trim();
		if (!editing && requiresKey && !trimmedKey) {
			setError(t('settings.openclawFormKeyRequired'));
			return;
		}
		if (showModelId && !trimmedModelId && !editing?.model) {
			setError(t('settings.openclawFormModelRequired'));
			return;
		}
		setSaving(true);
		setError(null);
		// info 覆盖层载荷：inherit 归一为 undefined（父组件删除键回退全局），custom 时携带自定义地址
		const proxyOverride: ProviderProxyOverride | undefined =
			proxyMode === 'inherit' || (proxyMode === undefined && !proxyUrl)
				? undefined
				: { mode: proxyMode, ...(proxyMode === 'custom' && proxyUrl.trim() ? { url: proxyUrl.trim() } : {}) };
		// info 身份覆盖载荷：inherit 归一 undefined；custom 携带可编辑字段；opencode 携带用量开关
		const identityOverride: ProviderIdentitySettings | undefined =
			identityPreset === 'inherit'
				? undefined
				: identityPreset === 'custom'
					? {
							preset: identityPreset,
							userAgentProduct: identityUserAgentProduct,
							entrypoint: identityEntrypoint,
							appHeaderValue: identityAppHeaderValue,
							clientAppValue: identityClientAppValue,
						}
					: identityPreset === 'opencode'
						? { preset: identityPreset, streamIncludeUsage: identityStreamIncludeUsage }
						: { preset: identityPreset };
		try {
			if (editing?.id) {
				const metadata = {
					...(editing.metadata ?? {}),
					enableVision,
				};
				await onSubmit({
					mode: 'update',
					providerId: editing.id,
					updates: {
						...(label.trim() ? { label: label.trim() } : {}),
						...(showBaseUrl ? { baseUrl: baseUrl.trim() || undefined } : {}),
						...(isCustomish ? { apiProtocol } : {}),
						...(showModelId ? { model: trimmedModelId || undefined } : {}),
						fallbackModels: normalizeOpenClawModels(fallbackModels),
						metadata,
					},
					apiKey: trimmedKey || undefined,
					proxyOverride,
					identityOverride,
				});
			} else {
				const now = new Date().toISOString();
				const accountId = selectedVendor.supportsMultipleAccounts
					? `${selectedVendor.id}-${crypto.randomUUID()}`
					: selectedVendor.id;
				await onSubmit({
					mode: 'create',
					account: {
						id: accountId,
						vendorId: selectedVendor.id,
						label: label.trim() || selectedVendor.name,
						authMode: selectedVendorId === 'ollama' ? 'local' : 'api_key',
						baseUrl: baseUrl.trim() || undefined,
						apiProtocol: isCustomish ? apiProtocol : undefined,
						model: showModelId ? trimmedModelId || undefined : undefined,
						fallbackModels: normalizeOpenClawModels(fallbackModels),
						metadata: { enableVision },
						enabled: true,
						isDefault: false,
						createdAt: now,
						updatedAt: now,
					},
					// info ollama 无需密钥时与 openclaw 一致写入本地占位
					apiKey:
						trimmedKey ||
						(selectedVendorId === 'ollama' ? 'ollama-local' : undefined),
					proxyOverride,
					identityOverride,
				});
			}
		} catch (err) {
			setError(String(err));
		} finally {
			setSaving(false);
		}
	}, [
		apiKey,
		apiProtocol,
		baseUrl,
		editing,
		enableVision,
		isCustomish,
		label,
		modelId,
		fallbackModels,
		onSubmit,
		selectedVendor,
		selectedVendorId,
		showBaseUrl,
		showModelId,
		requiresKey,
		proxyMode,
		proxyUrl,
		identityPreset,
		identityUserAgentProduct,
		identityEntrypoint,
		identityAppHeaderValue,
		identityClientAppValue,
		identityStreamIncludeUsage,
		t,
	]);

	const vendorName = selectedVendor
		? selectedVendor.id === 'custom'
			? t('settings.openclawFormCustom')
			: selectedVendor.name
		: '';

	return (
		<div className="ref-settings-ocp-form">
			{/* info 标题由外层设置抽屉承载，避免与抽屉标题重复 */}
			{!selectedVendor ? (
				<>
					<p className="ref-settings-field-hint">
						{t('settings.openclawFormLead')}
					</p>
					<div className="ref-settings-ocp-grid">
						{addableVendors.map((vendor) => (
							<button
								key={vendor.id}
								type="button"
								className="ref-settings-ocp-card"
								onClick={() => handleSelectVendor(vendor)}
							>
								<span className="ref-settings-ocp-card-title">
									<img
										className="ref-settings-ocp-icon"
										src={getProviderIconUrl(vendor.id)}
										alt=""
									/>
									<span className="ref-settings-ocp-card-name">
										{vendor.id === 'custom'
											? t('settings.openclawFormCustom')
											: vendor.name}
									</span>
								</span>
								<span className="ref-settings-ocp-card-meta">
									{vendor.modelIdPlaceholder || vendor.defaultBaseUrl || ''}
								</span>
							</button>
						))}
					</div>
					<div className="ref-settings-ocp-actions">
						<button
							type="button"
							className="ref-settings-add-model"
							onClick={onCancel}
						>
							{t('settings.openclawFormCancel')}
						</button>
					</div>
				</>
			) : (
				<div className="ref-settings-provider-creds">
					<div className="ref-settings-ocp-head">
						<span className="ref-settings-ocp-card-name ref-settings-ocp-head-name">
							<img
								className="ref-settings-ocp-icon"
								src={getProviderIconUrl(selectedVendor.id)}
								alt=""
							/>
							{vendorName}
						</span>
						{!editing ? (
							<button
								type="button"
								className="ref-settings-ocp-back"
								onClick={() => setSelectedVendorId(null)}
							>
								{t('settings.openclawFormBack')}
							</button>
						) : null}
					</div>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.providerName')}</span>
						<input
							value={label}
							onChange={(e) => setLabel(e.target.value)}
							placeholder={vendorName}
							autoComplete="off"
						/>
					</label>
					<label className="ref-settings-field ref-settings-field--compact">
						<span>
							{editing
								? t('settings.openclawFormReplaceKey')
								: t('settings.providerApiKey')}
						</span>
						<input
							value={apiKey}
							onChange={(e) => setApiKey(e.target.value)}
							type="password"
							placeholder={
								editing
									? editing.keyMasked || t('settings.openclawFormReplaceKey')
									: selectedVendor.placeholder
							}
							autoComplete="off"
						/>
					</label>
					{selectedVendor.apiKeyUrl ? (
						<a
							className="ref-settings-ocp-keylink"
							href={selectedVendor.apiKeyUrl}
							target="_blank"
							rel="noopener noreferrer"
						>
							{t('settings.openclawFormGetKey')}
						</a>
					) : null}
					{showBaseUrl ? (
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('settings.providerBaseUrl')}</span>
							<input
								value={baseUrl}
								onChange={(e) => setBaseUrl(e.target.value)}
								placeholder={selectedVendor.defaultBaseUrl}
								autoComplete="off"
							/>
						</label>
					) : null}
					{showModelId ? (
						<OpenClawModelPickerField
							label={t('settings.openclawFormModelId')}
							testId="openclaw-primary-model"
							discovery={modelDiscovery}
							selection={{ mode: 'single', value: modelId, onChange: setModelId }}
						/>
					) : null}
					<OpenClawModelPickerField
						label={t('settings.openclawFormModelsList')}
						testId="openclaw-fallback-models"
						hint={t('settings.openclawFormModelsListHint')}
						discovery={modelDiscovery}
						selection={{ mode: 'multiple', values: fallbackModels, onChange: setFallbackModels }}
					/>
					{isCustomish ? (
						<div className="ref-settings-field ref-settings-field--compact">
							<span>{t('settings.openclawFormProtocol')}</span>
							<div className="ref-settings-ocp-protocols">
								{PROTOCOL_OPTIONS.map((protocol) => (
									<button
										key={protocol}
										type="button"
										className={`ref-settings-ocp-card is-compact ${
											apiProtocol === protocol ? 'is-active' : ''
										}`}
										onClick={() => setApiProtocol(protocol)}
									>
										{protocol}
									</button>
								))}
							</div>
						</div>
					) : null}
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.providerProxy')}</span>
						<p className="ref-settings-proxy-hint ref-settings-field-footnote">
							{proxyMode === 'inherit'
								? t('settings.providerProxyInheritHint')
								: t('settings.providerProxyOverrideHint')}
						</p>
						<div className="ref-settings-ocp-protocols">
							{(['inherit', 'none', 'custom'] as const).map((mode) => (
								<button
									key={mode}
									type="button"
									className={`ref-settings-ocp-card is-compact ${
										proxyMode === mode ? 'is-active' : ''
									}`}
									onClick={() => setProxyMode(mode)}
								>
									{mode === 'inherit'
										? t('settings.providerProxyInherit')
										: mode === 'none'
											? t('settings.providerProxyNone')
											: t('settings.providerProxyCustom')}
								</button>
							))}
						</div>
					</label>
					{proxyMode === 'custom' ? (
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('settings.providerProxyCustomUrl')}</span>
							{/* info 详情解释置于输入框上方并单行省略（title 悬停看全文） */}
							<p
								className="ref-settings-proxy-hint ref-settings-field-footnote"
								title={t('settings.providerProxyCustomUrlHint')}
							>
								{t('settings.providerProxyCustomUrlHint')}
							</p>
							<input
								value={proxyUrl}
								onChange={(e) => setProxyUrl(e.target.value)}
								autoComplete="off"
								spellCheck={false}
								placeholder="http://127.0.0.1:7890"
							/>
						</label>
					) : null}
					<label className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.providerIdentity')}</span>
						<p className="ref-settings-proxy-hint ref-settings-field-footnote">
							{identityPreset === 'inherit'
								? t('settings.providerIdentityInheritHint')
								: t('settings.providerIdentityOverrideHint')}
						</p>
						<div className="ref-settings-ocp-protocols">
							{(
								[
									'inherit',
									'yuna-default',
									'claude-code',
									'codex',
									'antigravity',
									'opencode',
									'custom',
								] as const
							).map((preset) => (
								<button
									key={preset}
									type="button"
									className={`ref-settings-ocp-card is-compact ${
										identityPreset === preset ? 'is-active' : ''
									}`}
									onClick={() => handleSelectIdentityPreset(preset)}
								>
									{preset === 'inherit'
										? t('settings.providerIdentityInherit')
										: preset === 'yuna-default'
											? t('settings.general.identityPreset.yuna')
											: preset === 'claude-code'
												? t('settings.general.identityPreset.claudeCode')
												: preset === 'codex'
													? t('settings.general.identityPreset.codex')
													: preset === 'antigravity'
														? t('settings.general.identityPreset.antigravity')
														: preset === 'opencode'
															? t('settings.general.identityPreset.opencode')
															: t('settings.general.identityPreset.custom')}
								</button>
							))}
						</div>
					</label>
					{identityPreset === 'custom' ? (
						<div className="ref-settings-provider-identity-custom">
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.general.identityUserAgentProduct')}</span>
								<input
									type="text"
									value={identityUserAgentProduct}
									spellCheck={false}
									onChange={(e) => setIdentityUserAgentProduct(e.target.value)}
								/>
							</label>
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.general.identityEntrypoint')}</span>
								<input
									type="text"
									value={identityEntrypoint}
									spellCheck={false}
									onChange={(e) => setIdentityEntrypoint(e.target.value)}
								/>
							</label>
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.general.identityAppHeader')}</span>
								<input
									type="text"
									value={identityAppHeaderValue}
									spellCheck={false}
									onChange={(e) => setIdentityAppHeaderValue(e.target.value)}
								/>
							</label>
							<label className="ref-settings-field ref-settings-field--compact">
								<span>{t('settings.general.identityClientApp')}</span>
								<input
									type="text"
									value={identityClientAppValue}
									spellCheck={false}
									onChange={(e) => setIdentityClientAppValue(e.target.value)}
								/>
							</label>
						</div>
					) : null}
					{identityPreset === 'opencode' ? (
						<label className="ref-settings-field ref-settings-field--compact ref-settings-field--toggle">
							<span>{t('settings.general.identityStreamIncludeUsage')}</span>
							<button
								type="button"
								className={`ref-settings-toggle ${identityStreamIncludeUsage ? 'is-on' : ''}`}
								role="switch"
								aria-checked={identityStreamIncludeUsage}
								onClick={() => setIdentityStreamIncludeUsage(!identityStreamIncludeUsage)}
							>
								<span className="ref-settings-toggle-knob" />
							</button>
							<p className="ref-settings-proxy-hint ref-settings-field-footnote">
								{t('settings.general.identityStreamIncludeUsageHint')}
							</p>
						</label>
					) : null}
					<label className="ref-settings-ocp-vision">
						<input
							type="checkbox"
							checked={enableVision}
							onChange={(e) => setEnableVision(e.target.checked)}
						/>
						<span>
							{t('settings.openclawFormVision')}
							<small>{t('settings.openclawFormVisionHint')}</small>
						</span>
					</label>
					{editing && onPolicyChange ? (
						// info 编辑态策略区：停用原因 / 登录风险提示，变更即写回策略层
						<ModelsProviderPolicyFields policy={policy} onChange={onPolicyChange} />
					) : null}
					{error ? (
						<p className="ref-settings-field-hint ref-settings-ocp-error">
							{error}
						</p>
					) : null}
					{testHint ? (
						<p className="ref-settings-field-hint">{testHint}</p>
					) : null}
					<div className="ref-settings-ocp-actions">
						<button
							type="button"
							className="ref-settings-add-model"
							onClick={() => void handleTest()}
							disabled={testing || saving}
						>
							{testing
								? t('settings.openclawFormTesting')
								: t('settings.openclawFormTest')}
						</button>
						<button
							type="button"
							className="ref-settings-add-model"
							onClick={() => void handleSubmit()}
							disabled={testing || saving}
						>
							{saving
								? t('settings.openclawFormSaving')
								: t('settings.openclawFormSave')}
						</button>
						<button
							type="button"
							className="ref-settings-add-model"
							onClick={onCancel}
						>
							{t('settings.openclawFormCancel')}
						</button>
					</div>
				</div>
			)}
		</div>
	);
}

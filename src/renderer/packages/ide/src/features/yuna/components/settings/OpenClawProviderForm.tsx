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
import type {
	OpenClawAccountItem,
	OpenClawAccountPayload,
	OpenClawVendorItem,
} from '../../hooks/useOpenClawAccounts';

/** 保存载荷（新增走 account+apiKey，编辑走 providerId+updates+apiKey） */
export type OpenClawFormSubmit =
	| { mode: 'create'; account: OpenClawAccountPayload; apiKey?: string }
	| {
			mode: 'update';
			providerId: string;
			updates: Partial<OpenClawAccountPayload>;
			apiKey?: string;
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
	}) => Promise<{ valid: boolean; error?: string }>;
	onCancel: () => void;
}

/** 协议选项（custom/ollama 可选，与 openclaw 保持一致） */
const PROTOCOL_OPTIONS = [
	'openai-completions',
	'openai-responses',
	'anthropic-messages',
] as const;

/** 规范化多模型列表（按行拆分、去空白、去重） */
function normalizeModelsText(text: string): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const line of text.split('\n')) {
		const model = line.trim();
		if (!model || seen.has(model)) {
			continue;
		}
		seen.add(model);
		out.push(model);
	}
	return out;
}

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
	const [modelsText, setModelsText] = useState(
		(editing?.fallbackModels ?? []).join('\n'),
	);
	const [apiProtocol, setApiProtocol] = useState(
		editing?.apiProtocol ?? 'openai-completions',
	);
	const [enableVision, setEnableVision] = useState(
		(editing?.metadata?.enableVision as boolean | undefined) === true,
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

	/** 切换预设时回填默认值 */
	const handleSelectVendor = useCallback(
		(vendor: OpenClawVendorItem) => {
			setSelectedVendorId(vendor.id);
			setBaseUrl(vendor.defaultBaseUrl ?? '');
			setModelId(vendor.defaultModelId ?? '');
			setError(null);
			setTestHint(null);
		},
		[],
	);

	/** 测试密钥（新增=按预设验证；编辑=按目标账户验证） */
	const handleTest = useCallback(async () => {
		if (!selectedVendor) {
			return;
		}
		setTesting(true);
		setTestHint(null);
		try {
			const result = await onValidate({
				providerId: editing?.id || selectedVendor.id,
				apiKey: apiKey.trim() || undefined,
				baseUrl: baseUrl.trim() || undefined,
				apiProtocol: isCustomish ? apiProtocol : undefined,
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
	}, [apiKey, apiProtocol, baseUrl, editing?.id, isCustomish, onValidate, selectedVendor, t]);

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
						fallbackModels: normalizeModelsText(modelsText),
						metadata,
					},
					apiKey: trimmedKey || undefined,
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
						fallbackModels: normalizeModelsText(modelsText),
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
		modelsText,
		onSubmit,
		selectedVendor,
		selectedVendorId,
		showBaseUrl,
		showModelId,
		requiresKey,
		t,
	]);

	const vendorName = selectedVendor
		? selectedVendor.id === 'custom'
			? t('settings.openclawFormCustom')
			: selectedVendor.name
		: '';

	return (
		<div className="ref-settings-ocp-form">
			<div className="ref-settings-provider-group-title-wrap">
				<h3 className="ref-settings-provider-group-title">
					{editing
						? t('settings.openclawFormEdit')
						: t('settings.openclawFormAdd')}
				</h3>
			</div>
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
						<label className="ref-settings-field ref-settings-field--compact">
							<span>{t('settings.openclawFormModelId')}</span>
							<input
								value={modelId}
								onChange={(e) => setModelId(e.target.value)}
								placeholder={selectedVendor.modelIdPlaceholder}
								autoComplete="off"
							/>
						</label>
					) : null}
					<div className="ref-settings-field ref-settings-field--compact">
						<span>{t('settings.openclawFormModelsList')}</span>
						<textarea
							className="ref-settings-ocp-models"
							value={modelsText}
							onChange={(e) => setModelsText(e.target.value)}
							placeholder={t('settings.openclawFormModelsListPh')}
						/>
						<p className="ref-settings-field-hint">
							{t('settings.openclawFormModelsListHint')}
						</p>
					</div>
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

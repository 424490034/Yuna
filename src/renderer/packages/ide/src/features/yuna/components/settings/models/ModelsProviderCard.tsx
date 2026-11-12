/**
 * 提供商卡片：折叠头 + 凭证/身份字段 + 模型列表组合。
 */

import { useCallback, useMemo } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import type { ProviderIdentityPreset, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type {
	ProviderPoliciesSettings,
	ProviderPolicySetting,
} from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import { getProviderIconUrl } from '../../../utils/providerIcons';
import { OPENCLAW_PROVIDER_ID_PREFIX, resolvePlatformAccountKey, providerOAuthUsageDisplay } from './modelsPanel.helpers';
import type { ProviderDiscoverState } from './useProviderDiscover';
import { ModelsProviderCredsFields } from './ModelsProviderCredsFields';
import { ModelsProviderIdentityFields } from './ModelsProviderIdentityFields';
import { ModelsProviderPolicyFields } from './ModelsProviderPolicyFields';
import { ModelsProviderModelsList } from './ModelsProviderModelsList';

/** 单个提供商卡片入参（编辑动作自 useProviderEditActions 透传） */
export interface ModelsProviderCardProps {
	/** 目标提供商 */
	provider: UserLlmProvider;
	/** 是否展开 */
	expanded: boolean;
	/** 展开/收起切换 */
	onToggleExpanded: (providerId: string) => void;
	/** 提供商下可见模型条目 */
	subModels: UserModelEntry[];
	/** 当前默认模型 id */
	defaultModel: string;
	/** 全局身份设置 */
	globalProviderIdentity: ProviderIdentitySettings;
	/** 平台提供商身份覆盖层 */
	providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** provider 级策略（停用原因 / 登录风险） */
	providerPolicies?: ProviderPoliciesSettings;
	/** provider 级策略变更 */
	onChangeProviderPolicies?: (next: ProviderPoliciesSettings) => void;
	/** 平台默认账户 id */
	openclawDefaultAccountId: string;
	/** 平台账户 id → 厂商类型映射（图标解析用） */
	openclawAccountTypes: Map<string, string>;
	/** 模型发现状态 */
	discoverState?: ProviderDiscoverState;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 当前语言（OAuth 用量文案格式化） */
	locale: 'en' | 'zh-CN';
	/** 发起模型发现 */
	onDiscover: (provider: UserLlmProvider) => void;
	/** 打开平台表单（添加模型/编辑账户） */
	onEditPlatformProvider: (accountKey: string) => void;
	/** 设为平台默认账户 */
	onSetPlatformDefault: (accountKey: string) => void;
	/** 删除平台提供商 */
	onDeletePlatformProvider: (accountKey: string) => void;
	/** 追加空模型条目 */
	onAddModelToProvider: (providerId: string) => void;
	/** 删除提供商 */
	onRemoveProvider: (pid: string) => void;
	/** 补丁提供商 */
	onPatchProvider: (id: string, patch: Partial<UserLlmProvider>) => void;
	/** 补丁模型条目 */
	onPatchEntry: (id: string, patch: Partial<UserModelEntry>) => void;
	/** 删除模型条目 */
	onRemoveEntry: (id: string) => void;
	/** 设为默认模型 */
	onPickDefaultModel: (id: string) => void;
	/** 身份覆盖写入 */
	onPatchProviderIdentityOverride: (providerId: string, patch: Partial<ProviderIdentitySettings>) => void;
	/** 代理覆盖写入 */
	onPatchProviderProxyOverride: (providerId: string, patch: Partial<ProviderProxyOverride>) => void;
	/** 读取提供商身份覆盖预设 */
	providerIdentityOverridePreset: (provider: UserLlmProvider) => ProviderIdentityPreset;
	/** 读取代理覆盖模式 */
	providerProxyOverrideMode: (provider: UserLlmProvider) => ProviderProxyOverride['mode'];
	/** 读取代理自定义地址 */
	providerProxyOverrideUrl: (provider: UserLlmProvider) => string;
}

/**
 * 提供商卡片
 */
export function ModelsProviderCard(props: ModelsProviderCardProps) {
	const {
		provider,
		expanded,
		onToggleExpanded,
		subModels,
		defaultModel,
		globalProviderIdentity,
		openclawDefaultAccountId,
		openclawAccountTypes,
		discoverState,
		shell,
		locale,
		providerPolicies,
		onChangeProviderPolicies,
	} = props;
	const { t } = useI18n();

	const isPlatformManaged = provider.id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX);
	const providerBodyId = `settings-provider-body-${provider.id.replace(/[^A-Za-z0-9_-]/g, '-')}`;
	const identityPreset = props.providerIdentityOverridePreset(provider);
	const proxyMode = props.providerProxyOverrideMode(provider);
	// info 身份解析取值源：平台提供商读独立覆盖层（与 preset 回显同源），本地读 provider 内嵌字段
	const identityOverrideSource = isPlatformManaged
		? props.providerIdentityOverrides?.[provider.id]
		: provider.providerIdentity;
	const platformAccountKey = useMemo(() => resolvePlatformAccountKey(provider), [provider]);
	const oauthUsage = providerOAuthUsageDisplay(provider, locale, t);
	// info 策略键：平台提供商按账户 id、本地提供商按 provider id（与主进程断言候选一致）
	const policyKey = platformAccountKey ?? provider.id;
	const providerPolicy = providerPolicies?.[policyKey];

	/** 策略变更：空字段条目整体删除，避免留下无效策略 */
	const handlePolicyChange = useCallback(
		(next: ProviderPolicySetting) => {
			const disabledReason = next.disabledReason?.trim() ?? '';
			const loginWarning = next.loginWarning?.trim() ?? '';
			const merged: ProviderPoliciesSettings = { ...(providerPolicies ?? {}) };
			if (disabledReason || loginWarning) {
				merged[policyKey] = {
					...(disabledReason ? { disabledReason } : {}),
					...(loginWarning ? { loginWarning } : {}),
				};
			} else {
				delete merged[policyKey];
			}
			onChangeProviderPolicies?.(merged);
		},
		[policyKey, providerPolicies, onChangeProviderPolicies],
	);

	return (
		<li className="ref-settings-provider-shell">
			<div className={`ref-settings-provider-details ${expanded ? 'is-open' : ''}`}>
				<button
					type="button"
					className="ref-settings-provider-summary"
					aria-expanded={expanded}
					aria-controls={providerBodyId}
					onClick={() => onToggleExpanded(provider.id)}
				>
					<span className="ref-settings-provider-summary-chev" aria-hidden />
					{isPlatformManaged ? (
						<img
							className="ref-settings-ocp-icon"
							src={getProviderIconUrl(
								openclawAccountTypes.get(provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length)) ??
									provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length),
							)}
							alt=""
						/>
					) : null}
					<span className="ref-settings-provider-summary-text">
						{(provider.displayName ?? '').trim() || t('settings.providerUntitled')}
					</span>
					{provider.migratedToAccountId ? (
						<span className="ref-settings-default-pill">{t('settings.migratedBadge')}</span>
					) : null}
					<span className="ref-settings-provider-summary-tag">{t(`settings.paradigm.${provider.paradigm}`)}</span>
				</button>

				<div id={providerBodyId} className="ref-settings-provider-collapse" aria-hidden={!expanded}>
					<div className="ref-settings-provider-collapse-inner">
						<div className="ref-settings-provider-body">
							{isPlatformManaged ? (
								<div className="ref-settings-ocp-actions ref-settings-ocp-row-manage">
									{openclawDefaultAccountId === provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length) ? (
										<span className="ref-settings-default-pill">{t('settings.openclawDefaultBadge')}</span>
									) : (
										<button
											type="button"
											className="ref-settings-add-model ref-settings-add-model--small"
											onClick={() => props.onSetPlatformDefault(provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length))}
										>
											{t('settings.openclawDefaultBtn')}
										</button>
									)}
									<button
										type="button"
										className="ref-settings-add-model ref-settings-add-model--small"
										onClick={() => props.onEditPlatformProvider(provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length))}
									>
										{t('settings.openclawEditBtn')}
									</button>
									<button
										type="button"
										className="ref-settings-remove-model"
										onClick={() => props.onDeletePlatformProvider(provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length))}
									>
										{t('settings.removeProvider')}
									</button>
								</div>
							) : null}
							<ModelsProviderCredsFields
								provider={provider}
								isPlatformManaged={isPlatformManaged}
								proxyMode={proxyMode}
								providerProxyOverrideUrl={props.providerProxyOverrideUrl}
								onPatchProvider={props.onPatchProvider}
								onPatchProviderProxyOverride={props.onPatchProviderProxyOverride}
							/>
							<ModelsProviderIdentityFields
								provider={provider}
								identityPreset={identityPreset}
								globalProviderIdentity={globalProviderIdentity}
								identityOverrideSource={identityOverrideSource}
								onPatchProviderIdentityOverride={props.onPatchProviderIdentityOverride}
							/>
							<ModelsProviderPolicyFields policy={providerPolicy} onChange={handlePolicyChange} />
						</div>
						{oauthUsage ? (
							<div className={`ref-settings-oauth-usage ref-settings-oauth-usage--${oauthUsage.tone}`}>
								<div className="ref-settings-oauth-usage-title">{oauthUsage.title}</div>
								<div className="ref-settings-oauth-usage-body">{oauthUsage.body}</div>
								{oauthUsage.meta ? (
									<div className="ref-settings-oauth-usage-meta">{oauthUsage.meta}</div>
								) : null}
							</div>
						) : null}

						<ModelsProviderModelsList
							provider={provider}
							subModels={subModels}
							isPlatformManaged={isPlatformManaged}
							defaultModel={defaultModel}
							discoverState={discoverState}
							shell={shell}
							platformAccountKey={platformAccountKey}
							onDiscover={props.onDiscover}
							onEditPlatformProvider={props.onEditPlatformProvider}
							onAddModelToProvider={props.onAddModelToProvider}
							onRemoveProvider={props.onRemoveProvider}
							onPatchEntry={props.onPatchEntry}
							onRemoveEntry={props.onRemoveEntry}
							onPickDefaultModel={props.onPickDefaultModel}
						/>
					</div>
				</div>
			</div>
		</li>
	);
}

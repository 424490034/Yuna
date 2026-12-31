/**
 * 提供商卡片：折叠头 + 配置编辑入口 + 模型列表组合。
 */

import { useCallback, useMemo, useState } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import type { ProviderIdentityPreset, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../vendor/shared/ide/proxySettings';
import type {
	ProviderPoliciesSettings,
	ProviderPolicySetting,
} from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import { settingsOverlayConfirm } from '../SettingsOverlayShells';
import { OPENCLAW_PROVIDER_ID_PREFIX, resolvePlatformAccountKey, providerOAuthUsageDisplay, toggleProviderEnabledPolicy } from './modelsPanel.helpers';
import { ModelsProviderEditDrawer } from './ModelsProviderEditDrawer';
import { ModelsProviderManageActions } from './ModelsProviderManageActions';
import { ModelsProviderSummary } from './ModelsProviderSummary';
import { ModelsProviderInfo } from './ModelsProviderInfo';
import type { OpenClawAccountItem } from '../../../hooks/useOpenClawAccounts';
import type { ProviderDiscoverState } from './useProviderDiscover';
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
	/** 平台账户列表（只读信息区凭证/多模态/协议展示用） */
	openclawAccounts?: OpenClawAccountItem[];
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
	onDeletePlatformProvider: (accountKey: string) => Promise<void>;
	/** 追加模型条目（可携带新建抽屉已填字段） */
	onAddModelToProvider: (providerId: string, initial?: Partial<UserModelEntry>) => void;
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
	/** 复制当前提供商 */
	onCopyProvider: (provider: UserLlmProvider) => void;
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
		openclawAccounts,
		discoverState,
		shell,
		locale,
		providerPolicies,
		onChangeProviderPolicies,
		onDeletePlatformProvider,
	} = props;
	const { t } = useI18n();
	const isPlatformManaged = provider.id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX);
	const providerBodyId = `settings-provider-body-${provider.id.replace(/[^A-Za-z0-9_-]/g, '-')}`;
	const identityPreset = props.providerIdentityOverridePreset(provider);
	const proxyMode = props.providerProxyOverrideMode(provider);
	// info 身份解析取值源：平台提供商读独立覆盖层（与 preset 回显同口径），本地读 provider 内嵌字段
	const identityOverrideSource = isPlatformManaged
		? props.providerIdentityOverrides?.[provider.id]
		: provider.providerIdentity;
	const platformAccountKey = useMemo(() => resolvePlatformAccountKey(provider), [provider]);
	// info 平台账户原始数据（只读信息区展示凭证掩码 / 多模态 / 协议用）
	const platformAccount = useMemo(
		() => openclawAccounts?.find((account) => account.id === platformAccountKey),
		[openclawAccounts, platformAccountKey],
	);
	const oauthUsage = providerOAuthUsageDisplay(provider, locale, t);
	// info 策略键：平台提供商按账户 id、本地提供商按 provider id（与主进程断言候选一致）
	const policyKey = platformAccountKey ?? provider.id;
	const providerPolicy = providerPolicies?.[policyKey];
	/** 本地提供商配置抽屉是否打开 */
	const [providerEditOpen, setProviderEditOpen] = useState(false);
	/** 删除平台提供商前确认（原 window.confirm 迁移至统一确认框） */
	const confirmDeletePlatformProvider = useCallback(() => {
		/** 平台账户 key（ocp- 前缀之后为账户 id） */
		const accountKey = provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length);
		settingsOverlayConfirm({
			title: t('settings.removeProvider'),
			content: t('settings.openclawDeleteConfirm'),
			danger: true,
			okText: t('common.delete'),
			cancelText: t('common.cancel'),
			onOk: () => onDeletePlatformProvider(accountKey),
		});
	}, [provider.id, onDeletePlatformProvider, t]);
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
	/** 启用/停用切换：策略表纯函数计算后写回（无需变更时跳过） */
	const handleToggleProviderEnabled = useCallback(
		(target: UserLlmProvider, enabled: boolean) => {
			// info 策略键以目标提供商解析（与折叠头开关回显同口径）
			const key = resolvePlatformAccountKey(target) ?? target.id;
			const next = toggleProviderEnabledPolicy(
				{
					policies: providerPolicies,
					policyKey: key,
					enabled,
					fallbackDisabledReason: t('settings.providerToggle.disabledByToggle'),
				},
			);
			if (next) {
				onChangeProviderPolicies?.(next);
			}
		},
		[providerPolicies, onChangeProviderPolicies, t],
	);
	return (
		<li className="ref-settings-provider-shell">
			<div className={`ref-settings-provider-details ${expanded ? 'is-open' : ''}`}>
				<ModelsProviderSummary
					provider={provider}
					expanded={expanded}
					bodyId={providerBodyId}
					isPlatformManaged={isPlatformManaged}
					openclawAccountTypes={openclawAccountTypes}
					onToggleExpanded={onToggleExpanded}
					onCopyProvider={props.onCopyProvider}
					providerPolicies={providerPolicies}
					onToggleProviderEnabled={handleToggleProviderEnabled}
				/>
				<div id={providerBodyId} className="ref-settings-provider-collapse" aria-hidden={!expanded}>
					<div className="ref-settings-provider-collapse-inner">
						<div className="ref-settings-provider-body">
							{isPlatformManaged ? (
								<ModelsProviderManageActions
									accountKey={provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length)}
									isDefault={openclawDefaultAccountId === provider.id.slice(OPENCLAW_PROVIDER_ID_PREFIX.length)}
									onSetDefault={props.onSetPlatformDefault}
									onEdit={props.onEditPlatformProvider}
									onDelete={confirmDeletePlatformProvider}
								/>
							) : null}
							{/* info 平台提供商编辑统一走平台账户表单（ManageActions），本地提供商编辑走配置抽屉 */}
							{!isPlatformManaged ? (
								<div className="ref-settings-ocp-actions ref-settings-ocp-row-manage">
									<button
										type="button"
										className="ref-settings-add-model ref-settings-add-model--small"
										onClick={() => setProviderEditOpen(true)}
									>
										{t('settings.openclawEditBtn')}
									</button>
								</div>
							) : null}
							{/* info 只读配置信息区：以纯文字展示当前配置，编辑统一收敛到弹层 */}
							<ModelsProviderInfo
								provider={provider}
								isPlatformManaged={isPlatformManaged}
								platformAccount={platformAccount}
								proxyMode={proxyMode}
								proxyUrl={props.providerProxyOverrideUrl(provider)}
								identityPreset={identityPreset}
								policy={providerPolicy}
							/>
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
			{/* info 本地提供商身份/代理/策略编辑抽屉（平台提供商编辑走平台账户表单，不再渲染本抽屉） */}
			{!isPlatformManaged ? (
				<ModelsProviderEditDrawer
					open={providerEditOpen}
					provider={provider}
					isPlatformManaged={isPlatformManaged}
					identityPreset={identityPreset}
					globalProviderIdentity={globalProviderIdentity}
					identityOverrideSource={identityOverrideSource}
					policy={providerPolicy}
					proxyMode={proxyMode}
					providerProxyOverrideUrl={props.providerProxyOverrideUrl}
					onPatchProvider={props.onPatchProvider}
					onPatchProviderIdentityOverride={props.onPatchProviderIdentityOverride}
					onPatchProviderProxyOverride={props.onPatchProviderProxyOverride}
					onPolicyChange={handlePolicyChange}
					onClose={() => setProviderEditOpen(false)}
				/>
			) : null}
		</li>
	);
}

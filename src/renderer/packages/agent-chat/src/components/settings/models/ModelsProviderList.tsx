/**
 * 已添加提供商列表：按当前搜索过滤后的平铺列表。
 */

import { useMemo } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import type { OpenClawAccountItem } from '../../../hooks/useOpenClawAccounts';
import type { ProviderIdentityPreset, ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../vendor/shared/ide/proxySettings';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import type { ProviderDiscoverState } from './useProviderDiscover';
import { ModelsGlobalDefaultSelect } from './ModelsGlobalDefaultSelect';
import { ModelsProviderCard } from './ModelsProviderCard';

interface ModelsProviderListProps {
	/** 可见提供商列表（已过滤） */
	visibleProviders: UserLlmProvider[];
	/** 全量提供商（本地 + 平台，全局默认模型标签解析用） */
	allProviders: UserLlmProvider[];
	/** 全量模型条目（提供商下模型过滤用） */
	allModelEntries: UserModelEntry[];
	/** 当前搜索关键字 */
	deferredSearch: string;
	/** 各提供商展开状态 */
	expandedProviderIds: Record<string, boolean>;
	/** 展开/收起切换 */
	onToggleExpanded: (providerId: string) => void;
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
	/** 平台账户 id → 厂商类型映射 */
	openclawAccountTypes: Map<string, string>;
	/** 平台账户列表（只读信息区展示用） */
	openclawAccounts?: OpenClawAccountItem[];
	/** 各提供商发现状态表 */
	providerDiscoverStateById: Record<string, ProviderDiscoverState>;
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 当前语言 */
	locale: 'en' | 'zh-CN';
	/** 范式文案翻译函数（过滤用） */
	translateParadigm: (paradigm: string) => string;
	/** 以下为编辑动作透传 */
	onDiscover: (provider: UserLlmProvider) => void;
	onEditPlatformProvider: (accountKey: string) => void;
	onSetPlatformDefault: (accountKey: string) => void;
	onDeletePlatformProvider: (accountKey: string) => Promise<void>;
	onAddModelToProvider: (providerId: string, initial?: Partial<UserModelEntry>) => void;
	onRemoveProvider: (pid: string) => void;
	onPatchProvider: (id: string, patch: Partial<UserLlmProvider>) => void;
	onPatchEntry: (id: string, patch: Partial<UserModelEntry>) => void;
	onRemoveEntry: (id: string) => void;
	onPickDefaultModel: (id: string) => void;
	/** 复制单个提供商 */
	onCopyProvider: (provider: UserLlmProvider) => void;
	onPatchProviderIdentityOverride: (providerId: string, patch: Partial<ProviderIdentitySettings>) => void;
	onPatchProviderProxyOverride: (providerId: string, patch: Partial<ProviderProxyOverride>) => void;
	providerIdentityOverridePreset: (provider: UserLlmProvider) => ProviderIdentityPreset;
	providerProxyOverrideMode: (provider: UserLlmProvider) => ProviderProxyOverride['mode'];
	providerProxyOverrideUrl: (provider: UserLlmProvider) => string;
}

/**
 * 已添加提供商列表
 */
export function ModelsProviderList(props: ModelsProviderListProps) {
	const {
		visibleProviders,
		allProviders,
		allModelEntries,
		deferredSearch,
		expandedProviderIds,
		defaultModel,
		openclawDefaultAccountId,
		openclawAccountTypes,
		openclawAccounts,
		providerDiscoverStateById,
		shell,
		locale,
		translateParadigm,
	} = props;
	const { t } = useI18n();

	/** 按搜索关键字过滤提供商下的模型条目 */
	const modelsVisibleUnderProvider = useMemo(() => {
		return (provider: UserLlmProvider) => {
			const all = allModelEntries.filter((m) => m.providerId === provider.id);
			const q = deferredSearch.trim().toLowerCase();
			if (!q) {
				return all;
			}
			const headerHit =
				provider.displayName.toLowerCase().includes(q) || translateParadigm(provider.paradigm).toLowerCase().includes(q);
			if (headerHit) {
				return all;
			}
			return all.filter((m) => {
				const dn = m.displayName.toLowerCase();
				const rn = m.requestName.toLowerCase();
				return dn.includes(q) || rn.includes(q);
			});
		};
	}, [allModelEntries, deferredSearch, translateParadigm]);

	return (
		<div className="ref-settings-provider-groups" aria-label={t('settings.modelCatalog')}>
			<section className="ref-settings-provider-group">
				<div className="ref-settings-provider-group-head">
					<div className="ref-settings-provider-group-title-wrap">
						<h3 className="ref-settings-provider-group-title">{t('settings.providerGroup.added')}</h3>
					</div>
					<span className="ref-settings-provider-group-count">
						{t('settings.providerGroupCount', { count: String(visibleProviders.length) })}
					</span>
				</div>
				<ModelsGlobalDefaultSelect
					modelEntries={allModelEntries}
					providers={allProviders}
					value={defaultModel}
					onChange={props.onPickDefaultModel}
					providerPolicies={props.providerPolicies}
				/>
				<ul className="ref-settings-provider-root-list" aria-label={t('settings.providerGroup.added')}>
					{visibleProviders.map((prov) => (
						<ModelsProviderCard
							key={prov.id}
							provider={prov}
							expanded={expandedProviderIds[prov.id] === true}
							onToggleExpanded={props.onToggleExpanded}
							subModels={modelsVisibleUnderProvider(prov)}
							defaultModel={defaultModel}
							globalProviderIdentity={props.globalProviderIdentity}
							providerIdentityOverrides={props.providerIdentityOverrides}
							providerPolicies={props.providerPolicies}
							onChangeProviderPolicies={props.onChangeProviderPolicies}
							openclawDefaultAccountId={openclawDefaultAccountId}
							openclawAccountTypes={openclawAccountTypes}
							openclawAccounts={openclawAccounts}
							discoverState={providerDiscoverStateById[prov.id]}
							shell={shell}
							locale={locale}
							onDiscover={props.onDiscover}
							onEditPlatformProvider={props.onEditPlatformProvider}
							onSetPlatformDefault={props.onSetPlatformDefault}
							onDeletePlatformProvider={props.onDeletePlatformProvider}
							onAddModelToProvider={props.onAddModelToProvider}
							onRemoveProvider={props.onRemoveProvider}
							onPatchProvider={props.onPatchProvider}
							onPatchEntry={props.onPatchEntry}
							onRemoveEntry={props.onRemoveEntry}
							onPickDefaultModel={props.onPickDefaultModel}
							onCopyProvider={props.onCopyProvider}
							onPatchProviderIdentityOverride={props.onPatchProviderIdentityOverride}
							onPatchProviderProxyOverride={props.onPatchProviderProxyOverride}
							providerIdentityOverridePreset={props.providerIdentityOverridePreset}
							providerProxyOverrideMode={props.providerProxyOverrideMode}
							providerProxyOverrideUrl={props.providerProxyOverrideUrl}
						/>
					))}
				</ul>
			</section>
		</div>
	);
}

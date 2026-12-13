/**
 * 模型与供应商面板内容：组合编辑动作、发现/OAuth 流程与平台账户桥。
 */

import { useDeferredValue, useCallback, useMemo, useState } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../../../../../../../shared/ide/proxySettings';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import { useI18n } from '../../../i18n';
import { resolveProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import { ModelsToolbar } from './ModelsToolbar';
import { ModelsProviderList } from './ModelsProviderList';
import { ModelsDiscoverModal } from './ModelsDiscoverModal';
import { SettingsModelsFrontierPanel } from '../SettingsModelsFrontierPanel';
import { useProviderEditActions } from './useProviderEditActions';
import { useProviderDiscover } from './useProviderDiscover';
import { useOpenClawBridge } from './useOpenClawBridge';

/** 模型面板内容入参（自聚合面板透传） */
export interface ModelsPanelContentProps {
	/** 渲染进程 shell */
	shell: NonNullable<Window['yunaShell']> | null;
	/** 当前语言 */
	locale: 'en' | 'zh-CN';
	/** 当前默认模型 id */
	defaultModel: string;
	/** 本地提供商列表 */
	modelProviders: UserLlmProvider[];
	/** 模型条目列表 */
	modelEntries: UserModelEntry[];
	/** 全局身份设置 */
	providerIdentity: ProviderIdentitySettings;
	/** 平台提供商身份覆盖层 */
	providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** 平台提供商代理覆盖层 */
	providerProxyOverrides?: Record<string, ProviderProxyOverride>;
	/** provider 级策略（停用原因 / 登录风险） */
	providerPolicies?: ProviderPoliciesSettings;
	/** provider 级策略变更 */
	onChangeProviderPolicies?: (next: ProviderPoliciesSettings) => void;
	/** 提供商列表写回 */
	onChangeModelProviders: (providers: UserLlmProvider[]) => void;
	/** 模型条目写回 */
	onChangeModelEntries: (entries: UserModelEntry[]) => void;
	/** 默认模型写回 */
	onPickDefaultModel: (id: string) => void;
	/** 平台身份覆盖写入 */
	onChangeProviderIdentityOverride?: (providerId: string, next: ProviderIdentitySettings | undefined) => void;
	/** 平台代理覆盖写入 */
	onChangeProviderProxyOverride?: (providerId: string, next: ProviderProxyOverride | undefined) => void;
	/** 短暂 toast 提示 */
	showTransientToast?: (ok: boolean, text: string, durationMs?: number) => void;
}

/**
 * 模型与供应商面板内容
 */
export function ModelsPanelContent(props: ModelsPanelContentProps) {
	const {
		shell,
		locale,
		defaultModel,
		modelProviders,
		modelEntries,
		providerIdentity,
		providerIdentityOverrides,
		providerProxyOverrides,
		providerPolicies,
		onChangeProviderPolicies,
		onChangeModelProviders,
		onChangeModelEntries,
		onPickDefaultModel,
		onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
		showTransientToast,
	} = props;
	const { t } = useI18n();
	const [search, setSearch] = useState('');
	const deferredSearch = useDeferredValue(search);
	const [expandedProviderIds, setExpandedProviderIds] = useState<Record<string, boolean>>({});

	// info 提供商与模型条目编辑动作
	const editActions = useProviderEditActions({
		modelProviders,
		modelEntries,
		defaultModel,
		providerIdentityOverrides,
		providerProxyOverrides,
		onChangeModelProviders,
		onChangeModelEntries,
		onPickDefaultModel,
		onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
	});
	// info 模型发现与 OAuth 登录流程
	const discover = useProviderDiscover({
		shell,
		modelProviders,
		modelEntries,
		defaultModel,
		patchProvider: editActions.patchProvider,
		onChangeModelProviders,
		onChangeModelEntries,
		onPickDefaultModel,
		showTransientToast,
		t,
	});
	// info 平台（openclaw）目录桥与账户表单
	const openclawBridge = useOpenClawBridge({
		onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
		defaultModel,
		onPickDefaultModel,
		t,
	});

	/** 展开/收起提供商卡片 */
	const toggleProviderExpanded = (providerId: string) => {
		setExpandedProviderIds((prev) => ({ ...prev, [providerId]: prev[providerId] !== true }));
	};

	// info 全量提供商视图 = 本地可编辑提供商 + 平台只读提供商（身份覆盖层注入）
	const allProviders = useMemo(() => {
		const remote = openclawBridge.openclawBridge?.providers ?? [];
		const known = new Set(modelProviders.map((p) => p.id));
		const remoteMerged = remote.map((p) => {
			const override = providerIdentityOverrides?.[p.id];
			return override ? { ...p, providerIdentity: override } : p;
		});
		return [...modelProviders, ...remoteMerged.filter((p) => !known.has(p.id))];
	}, [modelProviders, openclawBridge.openclawBridge, providerIdentityOverrides]);

	// info 全量模型条目：本地持久化条目优先（平台条目落库后同 id 去重）
	const allModelEntries = useMemo(() => {
		const known = new Set(modelEntries.map((m) => m.id));
		return [...modelEntries, ...(openclawBridge.openclawBridge?.entries ?? []).filter((m) => !known.has(m.id))];
	}, [modelEntries, openclawBridge.openclawBridge]);

	/** 范式 id → 展示文案 */
	const translateParadigm = useCallback((paradigm: string) => t(`settings.paradigm.${paradigm}`), [t]);

	// info 搜索过滤后的可见提供商
	const visibleProviders = useMemo(() => {
		const q = deferredSearch.trim().toLowerCase();
		if (!q) {
			return allProviders;
		}
		return allProviders.filter((p) => {
			if (p.displayName.toLowerCase().includes(q) || translateParadigm(p.paradigm).toLowerCase().includes(q)) {
				return true;
			}
			return allModelEntries.some((m) => {
				if (m.providerId !== p.id) {
					return false;
				}
				return m.displayName.toLowerCase().includes(q) || m.requestName.toLowerCase().includes(q);
			});
		});
	}, [deferredSearch, allProviders, allModelEntries, translateParadigm]);

	// info 平台账户 id → 厂商类型映射（图标解析用；type 缺省回退账户 id）
	const openclawAccountTypes = useMemo(() => {
		const map = new Map<string, string>();
		for (const account of openclawBridge.openclawAccountsList) {
			if (account.id) {
				map.set(account.id, account.type ?? account.id);
			}
		}
		return map;
	}, [openclawBridge.openclawAccountsList]);

	return (
		<div className="ref-settings-panel ref-settings-panel--models">
			<p className="ref-settings-models-hint">{t('settings.modelsHint')}</p>
			<p className="ref-settings-models-provider-lead">{t('settings.modelsProviderLead')}</p>

			<ModelsToolbar
				search={search}
				onChangeSearch={setSearch}
				shell={shell}
				oauthLoginState={discover.oauthLoginState}
				onRunOAuthLogin={(provider) => void discover.runProviderOAuthLogin(provider)}
				providerProxyOverrides={providerProxyOverrides}
				providerIdentityOverrides={providerIdentityOverrides}
				providerPolicies={providerPolicies}
				onChangeProviderPolicies={onChangeProviderPolicies}
				onOpenPlatformProviderForm={openclawBridge.openPlatformProviderForm}
				openclawBridge={openclawBridge}
			/>

			<ModelsProviderList
				visibleProviders={visibleProviders}
				allProviders={allProviders}
				allModelEntries={allModelEntries}
				deferredSearch={deferredSearch}
				expandedProviderIds={expandedProviderIds}
				onToggleExpanded={toggleProviderExpanded}
				defaultModel={defaultModel}
				globalProviderIdentity={resolveProviderIdentitySettings(providerIdentity)}
				providerIdentityOverrides={providerIdentityOverrides}
				providerPolicies={providerPolicies}
				onChangeProviderPolicies={onChangeProviderPolicies}
				openclawDefaultAccountId={openclawBridge.openclawDefaultAccountId ?? ''}
				openclawAccountTypes={openclawAccountTypes}
				openclawAccounts={openclawBridge.openclawAccountsList}
				providerDiscoverStateById={discover.providerDiscoverStateById}
				shell={shell}
				locale={locale}
				translateParadigm={translateParadigm}
				onDiscover={(provider) => void discover.discoverModelsForProvider(provider)}
				onEditPlatformProvider={openclawBridge.handleEditPlatformProvider}
				onSetPlatformDefault={openclawBridge.handleSetPlatformDefault}
				onDeletePlatformProvider={openclawBridge.handleDeletePlatformProvider}
				onAddModelToProvider={editActions.addModelToProvider}
				onRemoveProvider={editActions.removeProvider}
				onPatchProvider={editActions.patchProvider}
				onPatchEntry={editActions.patchEntry}
				onRemoveEntry={editActions.removeEntry}
				onPickDefaultModel={onPickDefaultModel}
				onPatchProviderIdentityOverride={editActions.patchProviderIdentityOverride}
				onPatchProviderProxyOverride={editActions.patchProviderProxyOverride}
				providerIdentityOverridePreset={editActions.providerIdentityOverridePreset}
				providerProxyOverrideMode={editActions.providerProxyOverrideMode}
				providerProxyOverrideUrl={editActions.providerProxyOverrideUrl}
			/>

			<SettingsModelsFrontierPanel
				modelEntries={allModelEntries}
				modelProviders={allProviders}
				t={t}
			/>

			{discover.providerDiscoverModal ? (
				<ModelsDiscoverModal
					modal={discover.providerDiscoverModal}
					onClose={discover.dismissDiscoverModal}
					onImport={discover.applyProviderDiscoverImport}
				/>
			) : null}
		</div>
	);
}

/**
 * 模型与供应商面板内容：组合编辑动作、发现/OAuth 流程、导入导出与平台账户桥。
 */

import { useCallback, useMemo, useState } from 'react';
import type { UserLlmProvider, UserModelEntry } from '../../../utils/modelCatalog';
import type { ProviderIdentitySettings } from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../vendor/shared/ide/proxySettings';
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
import { useModelsPanelCatalog } from '../../../../../ide/src/features/yuna/components/settings/models/useModelsPanelCatalog';
import { useModelProviderTransfer } from '../../../../../ide/src/features/yuna/components/settings/models/useModelProviderTransfer';
import { ModelsProviderTransferDialogs } from '../../../../../ide/src/features/yuna/components/settings/models/ModelsProviderTransferDialogs';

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
	const [expandedProviderIds, setExpandedProviderIds] = useState<Record<string, boolean>>({});

	// info 提供商与模型条目编辑动作
	const editActions = useProviderEditActions({
		modelProviders,
		modelEntries,
		defaultModel,
		providerIdentityOverrides,
		providerProxyOverrides,
		providerPolicies,
		onChangeModelProviders,
		onChangeModelEntries,
		onPickDefaultModel,
		onChangeProviderIdentityOverride,
		onChangeProviderProxyOverride,
		onChangeProviderPolicies,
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
	// info 目录合并、搜索过滤与账户类型映射
	const catalog = useModelsPanelCatalog({
		search,
		modelProviders,
		modelEntries,
		openclawBridge: openclawBridge.openclawBridge,
		openclawAccountsList: openclawBridge.openclawAccountsList,
		providerIdentityOverrides,
		t,
	});
	// info 全局身份设置解析一次，供提供商列表与复制抽屉复用
	const resolvedGlobalProviderIdentity = useMemo(
		() => resolveProviderIdentitySettings(providerIdentity),
		[providerIdentity],
	);
	// info 导入导出与复制草稿编排
	const transfer = useModelProviderTransfer({
		localProviders: modelProviders,
		localModels: modelEntries,
		platformProviders: openclawBridge.openclawBridge?.providers ?? [],
		platformModels: openclawBridge.openclawBridge?.entries ?? [],
		platformIdentityOverrides: providerIdentityOverrides,
		platformProxyOverrides: providerProxyOverrides,
		providerPolicies,
		defaultModel,
		applyImportResult: editActions.applyProviderImportResult,
		saveProviderCopy: editActions.saveProviderCopy,
		showTransientToast,
		t,
	});

	/** 展开/收起提供商卡片 */
	const toggleProviderExpanded = useCallback((providerId: string) => {
		setExpandedProviderIds((prev) => ({ ...prev, [providerId]: prev[providerId] !== true }));
	}, []);

	/** 导入文件选择动作（稳定引用，避免依赖整个 transfer 对象） */
	const pickImportFile = transfer.pickImportFile;
	/** 打开导入文件选择 */
	const handleImport = useCallback(() => {
		void pickImportFile();
	}, [pickImportFile]);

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
				onImport={handleImport}
				onExport={transfer.openExport}
				importDisabled={transfer.importBusy || transfer.importApplying}
				exportDisabled={transfer.exporting}
			/>
			<ModelsProviderList
				visibleProviders={catalog.visibleProviders}
				allProviders={catalog.allProviders}
				allModelEntries={catalog.allModelEntries}
				deferredSearch={catalog.deferredSearch}
				expandedProviderIds={expandedProviderIds}
				onToggleExpanded={toggleProviderExpanded}
				defaultModel={defaultModel}
				globalProviderIdentity={resolvedGlobalProviderIdentity}
				providerIdentityOverrides={providerIdentityOverrides}
				providerPolicies={providerPolicies}
				onChangeProviderPolicies={onChangeProviderPolicies}
				openclawDefaultAccountId={openclawBridge.openclawDefaultAccountId ?? ''}
				openclawAccountTypes={catalog.openclawAccountTypes}
				openclawAccounts={openclawBridge.openclawAccountsList}
				providerDiscoverStateById={discover.providerDiscoverStateById}
				shell={shell}
				locale={locale}
				translateParadigm={catalog.translateParadigm}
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
				onCopyProvider={transfer.startCopy}
				onPatchProviderIdentityOverride={editActions.patchProviderIdentityOverride}
				onPatchProviderProxyOverride={editActions.patchProviderProxyOverride}
				providerIdentityOverridePreset={editActions.providerIdentityOverridePreset}
				providerProxyOverrideMode={editActions.providerProxyOverrideMode}
				providerProxyOverrideUrl={editActions.providerProxyOverrideUrl}
			/>
			<SettingsModelsFrontierPanel
				modelEntries={catalog.allModelEntries}
				modelProviders={catalog.allProviders}
				t={t}
			/>
			{discover.providerDiscoverModal ? (
				<ModelsDiscoverModal
					modal={discover.providerDiscoverModal}
					onClose={discover.dismissDiscoverModal}
					onImport={discover.applyProviderDiscoverImport}
				/>
			) : null}
			<ModelsProviderTransferDialogs
				transfer={transfer}
				providerCount={catalog.allProviders.length}
				globalProviderIdentity={resolvedGlobalProviderIdentity}
				onPickFile={handleImport}
			/>
		</div>
	);
}

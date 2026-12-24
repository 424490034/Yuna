/**
 * useProviderEditActions — 模型面板提供商/模型条目编辑动作集合。
 */

import { useCallback } from 'react';
import { createEmptyUserModel, type UserLlmProvider, type UserModelEntry } from '../../../utils/modelCatalog';
import {
	resolveProviderIdentitySettings,
	type ProviderIdentityPreset,
	type ProviderIdentitySettings,
} from '../../../utils/providerIdentitySettings';
import type { ProviderProxyOverride } from '../../../vendor/shared/ide/proxySettings';
import type { ProviderPoliciesSettings } from '../../../types/providerPolicyTypes';
import type { ModelProviderCopyDraft, ModelProviderImportResult } from '../../../../../ide/src/features/yuna/utils/modelProviderBackupApply';
import { OPENCLAW_PROVIDER_ID_PREFIX } from './modelsPanel.helpers';

/** hook 入参（提供商场数据与写回回调） */
export interface UseProviderEditActionsProps {
	/** 本地提供商列表 */
	modelProviders: UserLlmProvider[];
	/** 模型条目列表 */
	modelEntries: UserModelEntry[];
	/** 当前默认模型 id */
	defaultModel: string;
	/** 平台提供商身份覆盖层 */
	providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** 平台提供商代理覆盖层 */
	providerProxyOverrides?: Record<string, ProviderProxyOverride>;
	/** provider 级策略 */
	providerPolicies?: ProviderPoliciesSettings;
	/** 提供商列表写回 */
	onChangeModelProviders: (providers: UserLlmProvider[]) => void;
	/** 模型条目写回 */
	onChangeModelEntries: (entries: UserModelEntry[]) => void;
	/** 默认模型写回 */
	onPickDefaultModel: (id: string) => void;
	/** 平台提供商身份覆盖写入 */
	onChangeProviderIdentityOverride?: (providerId: string, next: ProviderIdentitySettings | undefined) => void;
	/** 平台提供商代理覆盖写入 */
	onChangeProviderProxyOverride?: (providerId: string, next: ProviderProxyOverride | undefined) => void;
	/** provider 级策略变更 */
	onChangeProviderPolicies?: (next: ProviderPoliciesSettings) => void;
}

/** hook 返回：提供商与模型条目的全部编辑动作 */
export interface UseProviderEditActionsResult {
	/** 补丁单个提供商 */
	patchProvider: (id: string, patch: Partial<UserLlmProvider>) => void;
	/** 删除提供商（连带其模型条目与默认选中） */
	removeProvider: (pid: string) => void;
	/** 向提供商追加模型条目（可携带新建抽屉已填字段） */
	addModelToProvider: (providerId: string, initial?: Partial<UserModelEntry>) => void;
	/** 补丁单个模型条目 */
	patchEntry: (id: string, patch: Partial<UserModelEntry>) => void;
	/** 删除单个模型条目 */
	removeEntry: (id: string) => void;
	/** 读取提供商身份覆盖预设（平台读覆盖层，本地读 provider 内） */
	providerIdentityOverridePreset: (provider: UserLlmProvider) => ProviderIdentityPreset;
	/** 读取每提供商代理覆盖模式 */
	providerProxyOverrideMode: (provider: UserLlmProvider) => ProviderProxyOverride['mode'];
	/** 读取每提供商代理自定义地址 */
	providerProxyOverrideUrl: (provider: UserLlmProvider) => string;
	/** 写入每提供商身份覆盖 */
	patchProviderIdentityOverride: (providerId: string, patch: Partial<ProviderIdentitySettings>) => void;
	/** 写入每提供商代理覆盖 */
	patchProviderProxyOverride: (providerId: string, patch: Partial<ProviderProxyOverride>) => void;
	/** 保存复制草稿 */
	saveProviderCopy: (draft: ModelProviderCopyDraft) => void;
	/** 写回导入结果 */
	applyProviderImportResult: (result: ModelProviderImportResult) => void;
}

/**
 * 模型面板提供商/模型条目编辑动作集合
 */
export function useProviderEditActions(props: UseProviderEditActionsProps): UseProviderEditActionsResult {
	const {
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
	} = props;

	/** 补丁单个提供商（平台提供商只读，不响应本地补丁） */
	const patchProvider = useCallback(
		(id: string, patch: Partial<UserLlmProvider>) => {
			if (id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
				return;
			}
			onChangeModelProviders(modelProviders.map((p) => (p.id === id ? { ...p, ...patch } : p)));
		},
		[modelProviders, onChangeModelProviders],
	);

	/** 删除提供商（连带其模型条目与默认选中） */
	const removeProvider = useCallback(
		(pid: string) => {
			const removedIds = new Set(modelEntries.filter((m) => m.providerId === pid).map((m) => m.id));
			onChangeModelProviders(modelProviders.filter((p) => p.id !== pid));
			onChangeModelEntries(modelEntries.filter((m) => m.providerId !== pid));
			if (removedIds.has(defaultModel)) {
				onPickDefaultModel('');
			}
		},
		[modelProviders, modelEntries, onChangeModelProviders, onChangeModelEntries, defaultModel, onPickDefaultModel],
	);

	/** 向提供商追加模型条目（携带新建抽屉已填字段） */
	const addModelToProvider = useCallback(
		(providerId: string, initial?: Partial<UserModelEntry>) => {
			/** 新建条目：空模板合并抽屉字段，providerId 固定为当前提供商 */
			const entry: UserModelEntry = { ...createEmptyUserModel(providerId), ...initial, providerId };
			onChangeModelEntries([...modelEntries, entry]);
		},
		[modelEntries, onChangeModelEntries],
	);

	/** 补丁单个模型条目（平台模型条目只读） */
	const patchEntry = useCallback(
		(id: string, patch: Partial<UserModelEntry>) => {
			if (id.startsWith('ocm-')) {
				return;
			}
			onChangeModelEntries(modelEntries.map((e) => (e.id === id ? { ...e, ...patch } : e)));
		},
		[modelEntries, onChangeModelEntries],
	);

	/** 删除单个模型条目 */
	const removeEntry = useCallback(
		(id: string) => {
			if (id.startsWith('ocm-')) {
				return;
			}
			onChangeModelEntries(modelEntries.filter((e) => e.id !== id));
			if (defaultModel === id) {
				onPickDefaultModel('');
			}
		},
		[modelEntries, onChangeModelEntries, defaultModel, onPickDefaultModel],
	);

	/** 读取提供商身份覆盖预设（平台读独立覆盖层，本地读 provider 内） */
	const providerIdentityOverridePreset = useCallback(
		(provider: UserLlmProvider): ProviderIdentityPreset => {
			// info 平台（openclaw）提供商身份覆盖存独立覆盖层（键=ocp-<账户id>），与写入路径同口径读取，
			// info 避免依赖 allProviders 合并结果，覆盖层变更即时回显（防止下拉选择后弹回「跟随全局」）
			if (provider.id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
				const override = providerIdentityOverrides?.[provider.id];
				if (override) {
					return override.preset ?? resolveProviderIdentitySettings(override).preset;
				}
				return 'inherit';
			}
			if (!provider.providerIdentity) {
				return 'inherit';
			}
			return provider.providerIdentity.preset ?? resolveProviderIdentitySettings(provider.providerIdentity).preset;
		},
		[providerIdentityOverrides],
	);

	/** 读取每提供商代理覆盖模式（平台提供商优先读独立覆盖层，缺省 inherit 跟随全局） */
	const providerProxyOverrideMode = useCallback(
		(provider: UserLlmProvider): ProviderProxyOverride['mode'] => {
			if (provider.id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
				return providerProxyOverrides?.[provider.id]?.mode ?? 'inherit';
			}
			return provider.proxy?.mode ?? 'inherit';
		},
		[providerProxyOverrides],
	);

	/** 读取每提供商代理自定义地址（平台读覆盖层，本地读 provider 内） */
	const providerProxyOverrideUrl = useCallback(
		(provider: UserLlmProvider): string => {
			if (provider.id.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
				return providerProxyOverrides?.[provider.id]?.url ?? '';
			}
			return provider.proxy?.url ?? '';
		},
		[providerProxyOverrides],
	);

	/** 写入每提供商身份覆盖（平台走覆盖层，本地走 provider 对象；inherit 回退即删除） */
	const patchProviderIdentityOverride = useCallback(
		(providerId: string, patch: Partial<ProviderIdentitySettings>) => {
			if (providerId.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
				const current = providerIdentityOverrides?.[providerId] ?? { preset: 'inherit' as const };
				const next: ProviderIdentitySettings = { ...current, ...patch };
				onChangeProviderIdentityOverride?.(
					providerId,
					next.preset === 'inherit' || next.preset === undefined ? undefined : next,
				);
				return;
			}
			const current =
				modelProviders.find((provider) => provider.id === providerId)?.providerIdentity ??
				({ preset: 'inherit' as const } as ProviderIdentitySettings);
			const next: ProviderIdentitySettings = { ...current, ...patch };
			if (next.preset === 'inherit') {
				patchProvider(providerId, { providerIdentity: undefined });
				return;
			}
			patchProvider(providerId, { providerIdentity: next });
		},
		[modelProviders, patchProvider, providerIdentityOverrides, onChangeProviderIdentityOverride],
	);

	/** 写入每提供商代理覆盖（平台走独立覆盖层，本地走 provider 对象） */
	const patchProviderProxyOverride = useCallback(
		(providerId: string, patch: Partial<ProviderProxyOverride>) => {
			if (providerId.startsWith(OPENCLAW_PROVIDER_ID_PREFIX)) {
				const current = providerProxyOverrides?.[providerId] ?? {};
				const next: ProviderProxyOverride = { ...current, ...patch };
				onChangeProviderProxyOverride?.(
					providerId,
					next.mode === 'inherit' || (next.mode === undefined && !next.url) ? undefined : next,
				);
				return;
			}
			const current = modelProviders.find((provider) => provider.id === providerId)?.proxy ?? {};
			const next: ProviderProxyOverride = { ...current, ...patch };
			if (next.mode === 'inherit' || (next.mode === undefined && !next.url)) {
				patchProvider(providerId, { proxy: undefined });
				return;
			}
			patchProvider(providerId, { proxy: next });
		},
		[modelProviders, patchProvider, providerProxyOverrides, onChangeProviderProxyOverride],
	);

	/** 保存复制草稿：追加提供商与模型，并写入新 id 对应的策略 */
	const saveProviderCopy = useCallback(
		(draft: ModelProviderCopyDraft) => {
			onChangeModelProviders([...modelProviders, draft.provider]);
			onChangeModelEntries([...modelEntries, ...draft.models]);
			if (draft.policy && onChangeProviderPolicies) {
				onChangeProviderPolicies({ ...(providerPolicies ?? {}), [draft.provider.id]: draft.policy });
			}
		},
		[
			modelProviders,
			modelEntries,
			providerPolicies,
			onChangeModelProviders,
			onChangeModelEntries,
			onChangeProviderPolicies,
		],
	);

	/** 写回导入结果：仅在确有新增或覆盖时更新，并同步默认模型与策略 */
	const applyProviderImportResult = useCallback(
		(result: ModelProviderImportResult) => {
			if (!result.hasChanges) {
				return;
			}
			onChangeModelProviders(result.providers);
			onChangeModelEntries(result.entries);
			if (result.defaultModel !== defaultModel) {
				onPickDefaultModel(result.defaultModel);
			}
			if (onChangeProviderPolicies && providerPolicies !== result.policies) {
				onChangeProviderPolicies(result.policies);
			}
		},
		[
			defaultModel,
			providerPolicies,
			onChangeModelProviders,
			onChangeModelEntries,
			onChangeProviderPolicies,
			onPickDefaultModel,
		],
	);

	return {
		patchProvider,
		removeProvider,
		addModelToProvider,
		patchEntry,
		removeEntry,
		providerIdentityOverridePreset,
		providerProxyOverrideMode,
		providerProxyOverrideUrl,
		patchProviderIdentityOverride,
		patchProviderProxyOverride,
		saveProviderCopy,
		applyProviderImportResult,
	};
}

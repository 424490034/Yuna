/**
 * 模型面板目录聚合：合并本地与平台提供商、模型，并按搜索过滤。
 */

import { useCallback, useDeferredValue, useMemo } from 'react';
import type { TFunction } from '../../../../../../../agent-chat/src/i18n';
import type { ProviderIdentitySettings } from '../../../../../../../agent-chat/src/utils/providerIdentitySettings';
import type { UserLlmProvider, UserModelEntry } from '../../../../../../../agent-chat/src/utils/modelCatalog';
import type { OpenClawAccountItem } from '../../../../../../../agent-chat/src/hooks/useOpenClawAccounts';
import type { OpenClawModelBridgeData } from '../../../../../../../agent-chat/src/components/settings/openclawModelBridge';

/** hook 入参 */
export interface UseModelsPanelCatalogProps {
	/** 搜索框当前值 */
	search: string;
	/** 本地提供商 */
	modelProviders: readonly UserLlmProvider[];
	/** 本地模型条目 */
	modelEntries: readonly UserModelEntry[];
	/** 平台目录桥数据 */
	openclawBridge: OpenClawModelBridgeData | null;
	/** 平台账户列表 */
	openclawAccountsList: readonly OpenClawAccountItem[];
	/** 平台身份覆盖层 */
	providerIdentityOverrides?: Record<string, ProviderIdentitySettings>;
	/** 翻译函数 */
	t: TFunction;
}

/** hook 返回 */
export interface UseModelsPanelCatalogResult {
	/** 过滤后的全部提供商（本地 + 平台） */
	allProviders: UserLlmProvider[];
	/** 全部模型条目（本地优先，平台去重） */
	allModelEntries: UserModelEntry[];
	/** 搜索过滤后的可见提供商 */
	visibleProviders: UserLlmProvider[];
	/** 平台账户 id → 厂商类型 */
	openclawAccountTypes: Map<string, string>;
	/** 范式展示文案翻译 */
	translateParadigm: (paradigm: string) => string;
	/** 防抖后的搜索词 */
	deferredSearch: string;
}

/**
 * 聚合模型面板的提供商与模型目录，并执行搜索过滤。
 */
export function useModelsPanelCatalog(props: UseModelsPanelCatalogProps): UseModelsPanelCatalogResult {
	const {
		search,
		modelProviders,
		modelEntries,
		openclawBridge,
		openclawAccountsList,
		providerIdentityOverrides,
		t,
	} = props;
	const deferredSearch = useDeferredValue(search);

	/** 范式展示文案翻译 */
	const translateParadigm = useCallback((paradigm: string) => t(`settings.paradigm.${paradigm}`), [t]);

	// info 全量提供商 = 本地可编辑提供商 + 平台只读提供商（身份覆盖层注入）
	const allProviders = useMemo(() => {
		const remote = openclawBridge?.providers ?? [];
		const known = new Set(modelProviders.map((provider) => provider.id));
		const remoteMerged = remote.map((provider) => {
			const override = providerIdentityOverrides?.[provider.id];
			return override ? { ...provider, providerIdentity: override } : provider;
		});
		return [...modelProviders, ...remoteMerged.filter((provider) => !known.has(provider.id))];
	}, [modelProviders, openclawBridge, providerIdentityOverrides]);

	// info 全量模型条目：本地持久化条目优先（平台条目落库后同 id 去重）
	const allModelEntries = useMemo(() => {
		const known = new Set(modelEntries.map((model) => model.id));
		return [...modelEntries, ...(openclawBridge?.entries ?? []).filter((model) => !known.has(model.id))];
	}, [modelEntries, openclawBridge]);

	// info 搜索过滤后的可见提供商
	const visibleProviders = useMemo(() => {
		const query = deferredSearch.trim().toLowerCase();
		if (!query) {
			return allProviders;
		}
		return allProviders.filter((provider) => {
			if (provider.displayName.toLowerCase().includes(query) || translateParadigm(provider.paradigm).toLowerCase().includes(query)) {
				return true;
			}
			return allModelEntries.some((model) => {
				if (model.providerId !== provider.id) {
					return false;
				}
				return model.displayName.toLowerCase().includes(query) || model.requestName.toLowerCase().includes(query);
			});
		});
	}, [deferredSearch, allProviders, allModelEntries, translateParadigm]);

	// info 平台账户 id → 厂商类型映射（图标解析用）
	const openclawAccountTypes = useMemo(() => {
		const map = new Map<string, string>();
		for (const account of openclawAccountsList) {
			if (account.id) {
				map.set(account.id, account.type ?? account.id);
			}
		}
		return map;
	}, [openclawAccountsList]);

	return { allProviders, allModelEntries, visibleProviders, openclawAccountTypes, translateParadigm, deferredSearch };
}

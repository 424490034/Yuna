/**
 * OpenClaw 模型目录桥接 hook
 * 挂载时经 ide axios 实例拉取主应用模型目录（/openclaw/models/catalog）与
 * 提供商列表（/openclaw/providers/list，取账户多模态开关），映射为模型选择器条目
 * （oc: 前缀 + alreadyAdded + supportsVision 标记）。
 * 端点不可达/失败时静默退化为空数组（目录分组不展示，功能不中断）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { axiosInstance } from '../../../config/setupAxios';
import type { UserModelEntry } from '../utils/modelCatalog';
import {
	mapOpenClawCatalogItems,
	type OpenClawCatalogInput,
	type OpenClawCatalogPickerItem,
} from '../utils/openClawCatalog';

/** 主应用模型目录端点（nodeServer POST，与主应用 useModelsCatalog 同源） */
const OPEN_CLAW_MODELS_CATALOG_URL = '/openclaw/models/catalog';
/** 主应用提供商列表端点（GET；取账户 metadata.enableVision 多模态开关） */
const OPEN_CLAW_PROVIDERS_LIST_URL = '/openclaw/providers/list';

/** 目录响应 DTO（result 数组；失败/不可达时无 result） */
interface ModelsCatalogResponse {
	/** 模型目录列表 */
	result?: OpenClawCatalogInput[];
	/** 错误信息 */
	error?: string;
}

/** 提供商列表单项（宽松形状；仅取 id 与多模态开关） */
interface OpenClawProviderListItem {
	id?: string;
	metadata?: { enableVision?: boolean };
}

export function useOpenClawCatalogBridge(
	modelEntries: UserModelEntry[]
): { catalogItems: OpenClawCatalogPickerItem[] } {
	/** 目录原始数据（拉取失败/不可达时保持空数组） */
	const [catalog, setCatalog] = useState<OpenClawCatalogInput[]>([]);
	/** 账户多模态开关索引（accountKey → enableVision；拉取失败保持空 → 门控保守禁用） */
	const [visionByProvider, setVisionByProvider] = useState<ReadonlyMap<string, boolean>>(new Map());
	/** 防重复拉取标记（挂载后仅请求一次） */
	const fetchedRef = useRef(false);

	// 挂载时拉取目录与提供商列表（失败静默：主应用端点不可达时目录分组退化为空）
	useEffect(() => {
		if (fetchedRef.current) {
			return;
		}
		fetchedRef.current = true;
		let cancelled = false;

		void (async () => {
			try {
				const [catalogResp, providerResp] = await Promise.all([
					axiosInstance.post<ModelsCatalogResponse>(OPEN_CLAW_MODELS_CATALOG_URL, {}),
					axiosInstance.get<OpenClawProviderListItem[]>(OPEN_CLAW_PROVIDERS_LIST_URL),
				]);
				const result = Array.isArray(catalogResp.data?.result) ? catalogResp.data.result : [];
				const providerItems = Array.isArray(providerResp.data) ? providerResp.data : [];
				// info 账户多模态索引：仅显式 enableVision===true 记为支持（缺省保守禁用）
				const visionMap = new Map<string, boolean>();
				for (const item of providerItems) {
					const accountKey = String(item?.id ?? '').trim();
					if (accountKey) {
						visionMap.set(accountKey, item.metadata?.enableVision === true);
					}
				}
				if (!cancelled) {
					setCatalog(result);
					setVisionByProvider(visionMap);
				}
			} catch {
				// 静默退化：目录不可达时保持空数组
				if (!cancelled) {
					setCatalog([]);
					setVisionByProvider(new Map());
				}
			}
		})();

		return () => {
			cancelled = true;
		};
	}, []);

	// 目录项映射（oc: 前缀 + alreadyAdded + 账户多模态桥接），entries 变化时重算去重
	const catalogItems = useMemo(
		() => mapOpenClawCatalogItems(catalog, modelEntries, visionByProvider),
		[catalog, modelEntries, visionByProvider]
	);

	return { catalogItems };
}

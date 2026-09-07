/**
 * OpenClaw 模型目录桥接 hook
 * 挂载时经 ide axios 实例（nodeServer /openclaw/models/catalog）拉取主应用模型目录，
 * 映射为模型选择器条目（oc: 前缀），并按 settings 快照 entries 标记已添加。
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

/** 目录响应 DTO（result 数组；失败/不可达时无 result） */
interface ModelsCatalogResponse {
	/** 模型目录列表 */
	result?: OpenClawCatalogInput[];
	/** 错误信息 */
	error?: string;
}

export function useOpenClawCatalogBridge(
	modelEntries: UserModelEntry[]
): { catalogItems: OpenClawCatalogPickerItem[] } {
	/** 目录原始数据（拉取失败/不可达时保持空数组） */
	const [catalog, setCatalog] = useState<OpenClawCatalogInput[]>([]);
	/** 防重复拉取标记（挂载后仅请求一次） */
	const fetchedRef = useRef(false);

	// 挂载时拉取目录（失败静默：主应用端点不可达时目录分组退化为空）
	useEffect(() => {
		if (fetchedRef.current) {
			return;
		}
		fetchedRef.current = true;
		let cancelled = false;

		void (async () => {
			try {
				const resp = await axiosInstance.post<ModelsCatalogResponse>(
					OPEN_CLAW_MODELS_CATALOG_URL,
					{}
				);
				const result = Array.isArray(resp.data?.result) ? resp.data.result : [];
				if (!cancelled) {
					setCatalog(result);
				}
			} catch {
				// 静默退化：目录不可达时保持空数组
				if (!cancelled) {
					setCatalog([]);
				}
			}
		})();

		return () => {
			cancelled = true;
		};
	}, []);

	// 目录项映射（oc: 前缀 + alreadyAdded 标记），entries 变化时重算去重
	const catalogItems = useMemo(
		() => mapOpenClawCatalogItems(catalog, modelEntries),
		[catalog, modelEntries]
	);

	return { catalogItems };
}

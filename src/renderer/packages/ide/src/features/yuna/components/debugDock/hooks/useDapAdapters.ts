// info Dock 适配器控制：挂载时拉取内置适配器可用性清单（不可用时展示安装提示）

import { useEffect, useRef, useState } from 'react';
import { useDapAdapters } from '../../../../../../../agent-chat/src/apis/dap';
import type { DapAdapterItem } from '../../../../../../../agent-chat/src/apis/dap';

/** 适配器控制器返回值 */
export interface DapAdaptersController {
	/** 适配器清单 */
	adapters: DapAdapterItem[];
	/** 清单加载中 */
	loading: boolean;
}

/** 适配器控制器 */
export function useDapAdaptersList(): DapAdaptersController {
	// info 适配器清单请求
	const [, fetchAdapters] = useDapAdapters();
	// info 清单与加载态
	const [adapters, setAdapters] = useState<DapAdapterItem[]>([]);
	const [loading, setLoading] = useState(false);
	// info 以 ref 镜像最新 fetch，避免 effect 依赖 useCallback
	const fetchRef = useRef(fetchAdapters);
	fetchRef.current = fetchAdapters;

	// info 挂载时拉取一次
	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		fetchRef
			.current({ data: {} })
			.then((res) => {
				if (!cancelled && res.data?.ok) setAdapters(res.data.adapters ?? []);
			})
			.catch(() => undefined)
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, []);

	return { adapters, loading };
}

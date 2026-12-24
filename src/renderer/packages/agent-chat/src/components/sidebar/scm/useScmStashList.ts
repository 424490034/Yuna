/**
 * SCM 储藏列表状态：展开时懒加载条目，弹出与删除交由调用方执行。
 */

import { useCallback, useState } from 'react';
import type { ScmStashItem } from './ScmStashList';

/** 储藏列表入参 */
export interface ScmStashListParams {
	/** 拉取条目 */
	list(): Promise<{ items?: Array<{ index: number; message: string }> } | null>;
}

/** 储藏列表结果 */
export interface ScmStashListState {
	/** 是否展开 */
	open: boolean;
	/** 条目集合 */
	items: ScmStashItem[];
	/** 切换展开（首次展开懒加载） */
	toggle(): void;
}

/** 储藏列表 hook */
export function useScmStashList(params: ScmStashListParams): ScmStashListState {
	const { list } = params;
	// 展开态
	const [open, setOpen] = useState(false);
	// 条目集合
	const [items, setItems] = useState<ScmStashItem[]>([]);

	/** 切换展开并在首次展开时拉取条目 */
	const toggle = useCallback(() => {
		if (open) {
			setOpen(false);
			return;
		}
		void (async () => {
			const r = await list();
			setItems((r?.items ?? []).map((it) => ({ index: it.index, message: it.message })));
			setOpen(true);
		})();
	}, [open, list]);

	return { open, items, toggle };
}

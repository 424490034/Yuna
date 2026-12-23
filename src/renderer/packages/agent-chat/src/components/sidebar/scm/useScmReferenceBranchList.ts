/**
 * 参考根分支列表状态：按需加载、展开切换与检出。
 */

import { useCallback, useState } from 'react';

/** 参考根分支列表入参 */
export interface ScmReferenceBranchListParams {
	/** 拉取分支 */
	list(): Promise<{ branches: string[]; current: string } | null>;
	/** 检出分支 */
	checkout(name: string): void;
}

/** 参考根分支列表结果 */
export interface ScmReferenceBranchListState {
	/** 是否展开 */
	open: boolean;
	/** 分支列表 */
	branches: string[];
	/** 当前分支 */
	current: string;
	/** 是否加载中 */
	loading: boolean;
	/** 切换展开（首次展开懒加载） */
	toggle(): void;
	/** 重新加载 */
	reload(): void;
	/** 检出分支（收起列表） */
	select(name: string): void;
}

/** 参考根分支列表 hook */
export function useScmReferenceBranchList(params: ScmReferenceBranchListParams): ScmReferenceBranchListState {
	const { list, checkout } = params;
	// 展开态
	const [open, setOpen] = useState(false);
	// 分支列表
	const [branches, setBranches] = useState<string[]>([]);
	// 当前分支
	const [current, setCurrent] = useState('');
	// 加载态
	const [loading, setLoading] = useState(false);

	/** 拉取分支列表 */
	const reload = useCallback(() => {
		setLoading(true);
		void (async () => {
			try {
				const r = await list();
				setBranches(r?.branches ?? []);
				setCurrent(r?.current ?? '');
			} finally {
				setLoading(false);
			}
		})();
	}, [list]);

	/** 切换展开并在首次展开时加载 */
	const toggle = useCallback(() => {
		if (open) {
			setOpen(false);
			return;
		}
		setOpen(true);
		reload();
	}, [open, reload]);

	/** 检出分支并收起列表 */
	const select = useCallback(
		(name: string) => {
			setOpen(false);
			if (name !== current) {
				checkout(name);
			}
		},
		[current, checkout]
	);

	return { open, branches, current, loading, toggle, reload, select };
}

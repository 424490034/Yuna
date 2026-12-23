/**
 * SCM 远程分支列表状态：选择弹框打开时拉取远程分支，供本地/远程分组展示。
 *
 * 拉取失败静默降级为空列表（弹框仍可用本地分支）；检出远程分支交由调用方
 * 走各自的写操作包装（loading / 错误提示 / 刷新）。
 */

import { useCallback, useEffect, useRef, useState } from 'react';

/** shell 最小接口 */
type Shell = NonNullable<Window['yunaShell']>;

/** 远程分支列表入参 */
export interface UseScmRemoteBranchListParams {
	/** shell API */
	shell: Shell | undefined;
	/** 仓库标识（缺省主项目） */
	rootKey?: string;
	/** 选择弹框是否打开 */
	open: boolean;
}

/** 远程分支列表结果 */
export interface UseScmRemoteBranchListState {
	/** 远程分支名（origin/xxx） */
	remoteBranches: string[];
	/** 是否加载中 */
	loading: boolean;
	/** 手动刷新 */
	reload(): void;
}

/** 远程分支列表 hook */
export function useScmRemoteBranchList(
	params: UseScmRemoteBranchListParams,
): UseScmRemoteBranchListState {
	const { shell, open } = params;
	const rootKey = params.rootKey ?? 'main';
	const [remoteBranches, setRemoteBranches] = useState<string[]>([]);
	const [loading, setLoading] = useState(false);
	// 最新挂载状态，避免卸载后回写
	const aliveRef = useRef(true);

	useEffect(() => {
		aliveRef.current = true;
		return () => {
			aliveRef.current = false;
		};
	}, []);

	/** 拉取远程分支列表 */
	const load = useCallback(async () => {
		if (!shell) {
			setRemoteBranches([]);
			return;
		}
		setLoading(true);
		try {
			const result = (await shell.invoke('git:listRemoteBranches', rootKey)) as
				| { ok?: boolean; branches?: Array<{ name?: string }> }
				| null;
			const names =
				result?.ok === true && Array.isArray(result.branches)
					? result.branches
							.map((row) => (typeof row.name === 'string' ? row.name.trim() : ''))
							.filter(Boolean)
					: [];
			if (aliveRef.current) {
				setRemoteBranches(names);
			}
		} catch {
			if (aliveRef.current) {
				setRemoteBranches([]);
			}
		} finally {
			if (aliveRef.current) {
				setLoading(false);
			}
		}
	}, [shell, rootKey]);

	// 仅在弹框打开时拉取，避免常驻查询远程分支
	useEffect(() => {
		if (!open) {
			return;
		}
		void load();
	}, [open, load]);

	return {
		remoteBranches,
		loading,
		reload: () => {
			void load();
		},
	};
}

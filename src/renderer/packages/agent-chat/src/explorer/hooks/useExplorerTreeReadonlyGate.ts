/**
 * useExplorerTreeReadonlyGate — 资源管理器只读门禁（只读根集合、只读 glob、导入目标判定）。
 * 只读 glob 判定统一走 explorerReadonly 的共享实现，本 hook 只做配置映射与根级叠加。
 */

import { useCallback, useMemo } from 'react';
import { isReadonlyByGlobs } from '../explorerReadonly';
import type { ExplorerViewSettings } from '../explorerSettings';
import { MAIN_ROOT_KEY } from '../../utils/workspaceFolders';

/** hook 参数 */
export type UseExplorerTreeReadonlyGateParams = {
	/** 资源管理器视图设置 */
	viewSettings: ExplorerViewSettings;
	/** 根清单（exists=false 视为失联） */
	roots: { rootKey: string; exists: boolean }[];
	/** 显式只读根键清单 */
	readOnlyRootKeys?: readonly string[];
	/** 参考根是否可编辑（undefined 不置锁） */
	referenceRootsEditable?: boolean;
	/** 上层导入目标只读补充判定 */
	isReadonlyRel?: (rootKey: string, rel: string) => boolean;
};

/** hook 产出 */
export type ExplorerTreeReadonlyGate = {
	/** 路径是否因只读 glob 配置只读 */
	isReadonlyByGlob: (rel: string, isDir: boolean) => boolean;
	/** 只读根键集合 */
	readOnlyRootSet: ReadonlySet<string>;
	/** 系统剪贴板导入目标只读判定 */
	isImportTargetReadonly: (rootKey: string, destRel: string) => boolean;
};

/**
 * 创建只读门禁。
 * @param p 视图设置、根清单与上层补充判定
 */
export function useExplorerTreeReadonlyGate(p: UseExplorerTreeReadonlyGateParams): ExplorerTreeReadonlyGate {
	/** 只读 glob 配置（files.readonlyInclude/readonlyExclude） */
	const readonlyGlobs = useMemo(
		() => ({ include: p.viewSettings.readonlyInclude, exclude: p.viewSettings.readonlyExclude }),
		[p.viewSettings.readonlyInclude, p.viewSettings.readonlyExclude],
	);

	/** 路径是否因只读 glob 配置只读 */
	const isReadonlyByGlob = useCallback(
		(rel: string, isDir: boolean) => isReadonlyByGlobs(rel, isDir, readonlyGlobs),
		[readonlyGlobs],
	);

	/** 只读根键集合（显式清单优先；未接线 undefined 时不置锁；参考根不可编辑时整组置锁，主根永不置锁） */
	const readOnlyRootSet = useMemo(() => {
		if (p.readOnlyRootKeys) {
			return new Set(p.readOnlyRootKeys);
		}
		if (p.referenceRootsEditable === undefined || p.referenceRootsEditable === true) {
			return new Set<string>();
		}
		return new Set(p.roots.filter((r) => r.rootKey !== MAIN_ROOT_KEY).map((r) => r.rootKey));
	}, [p.readOnlyRootKeys, p.referenceRootsEditable, p.roots]);

	/** 系统剪贴板导入目标只读判定（只读根 ∪ 只读 glob ∪ 上层注入实现） */
	const isImportTargetReadonly = useCallback(
		(rootKeyOfTarget: string, destRel: string) => {
			if (readOnlyRootSet.has(rootKeyOfTarget)) {
				return true;
			}
			if (p.isReadonlyRel?.(rootKeyOfTarget, destRel) === true) {
				return true;
			}
			return destRel !== '' && isReadonlyByGlob(destRel, true);
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[readOnlyRootSet, p.isReadonlyRel, isReadonlyByGlob],
	);

	return { isReadonlyByGlob, readOnlyRootSet, isImportTargetReadonly };
}

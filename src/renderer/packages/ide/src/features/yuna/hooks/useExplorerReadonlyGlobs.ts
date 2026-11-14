/** useExplorerReadonlyGlobs — 保存链只读 glob 配置派生（files.readonlyInclude / files.readonlyExclude） */

import { useMemo } from 'react';

/** 保存链只读 glob 配置（写盘请求入参形状） */
export type SaveReadonlyGlobs = {
	/** 只读命中规则 */
	include: string[];
	/** 只读豁免规则 */
	exclude: string[];
};

/**
 * 派生保存链只读 glob 配置（随写盘请求下发主进程门禁）。
 * @param include 只读命中规则
 * @param exclude 只读豁免规则
 */
export function useExplorerReadonlyGlobs(
	include?: string[],
	exclude?: string[],
): SaveReadonlyGlobs {
	return useMemo(
		() => ({ include: include ?? [], exclude: exclude ?? [] }),
		[include, exclude],
	);
}

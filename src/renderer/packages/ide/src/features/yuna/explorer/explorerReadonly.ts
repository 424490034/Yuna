/**
 * explorerReadonly — 只读 glob 判定（files.readonlyInclude / files.readonlyExclude）。
 *
 * 语义：路径自身或任一祖先命中 include，且自身与祖先均未命中 exclude 时视为只读；
 * include 为空表示不启用只读规则。祖先命中保证目录只读时其下条目同样只读。
 */

import { isPathExcludedByGlobs } from '../../../../../../../shared/ide/explorerGlob';

/** 只读 glob 配置 */
export type ExplorerReadonlyGlobs = {
	/** 只读命中规则（空列表不启用） */
	include: readonly string[];
	/** 只读豁免规则（命中则不置只读） */
	exclude: readonly string[];
};

/** 路径归一（去空白 + 反斜杠转正斜杠 + 去掉首尾斜杠） */
function normalizeRel(relPath: string): string {
	return relPath.trim().replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
}

/**
 * 路径自身或任一祖先命中 glob 规则（祖先一律按目录类型判定）。
 * @param relPath 工作区相对路径（正斜杠）
 * @param isDirectory 末段是否为目录
 * @param patterns glob 列表
 */
export function isPathOrAncestorInGlobs(
	relPath: string,
	isDirectory: boolean,
	patterns: readonly string[],
): boolean {
	if (patterns.length === 0) {
		return false;
	}
	/** 归一后的路径（空串表示根，根不参与判定） */
	const normalized = normalizeRel(relPath);
	if (!normalized) {
		return false;
	}
	/** 路径段 */
	const segments = normalized.split('/').filter(Boolean);
	for (let index = 1; index <= segments.length; index += 1) {
		/** 当前前缀是否为末段 */
		const isLast = index === segments.length;
		/** 前缀路径（祖先为目录，末段按真实类型） */
		const prefix = segments.slice(0, index).join('/');
		if (isPathExcludedByGlobs(prefix, isLast ? isDirectory : true, patterns)) {
			return true;
		}
	}
	return false;
}

/**
 * 判断路径是否因只读 glob 配置而只读。
 * @param relPath 工作区相对路径（正斜杠）
 * @param isDirectory 是否目录
 * @param globs 只读 glob 配置
 */
export function isReadonlyByGlobs(
	relPath: string,
	isDirectory: boolean,
	globs: ExplorerReadonlyGlobs,
): boolean {
	if (globs.include.length === 0) {
		return false;
	}
	if (!isPathOrAncestorInGlobs(relPath, isDirectory, globs.include)) {
		return false;
	}
	return !isPathOrAncestorInGlobs(relPath, isDirectory, globs.exclude);
}

/**
 * 创建相对路径只读判定器（缺省按文件类型判定）。
 * 供动作桥/树层在发起写请求前复用同一份 glob 语义。
 * @param globs 只读 glob 配置
 */
export function createReadonlyRelChecker(
	globs: ExplorerReadonlyGlobs,
): (relPath: string, isDirectory?: boolean) => boolean {
	return (relPath, isDirectory = false) => isReadonlyByGlobs(relPath, isDirectory, globs);
}

/**
 * 只读配置是否启用（include 非空）。
 * @param globs 只读 glob 配置
 */
export function hasReadonlyGlobs(globs: ExplorerReadonlyGlobs): boolean {
	return globs.include.length > 0;
}

/**
 * explorerMutationShared — 写操作子模块共用的小工具（路径归一、子路径拼接、路径重映射、跳过原因汇总）。
 */

import type { TFunction } from '../../i18n';
import type { ExplorerReadonlyGlobs } from '../explorerReadonly';

/** 写类通道 options（参考根键 + 只读 glob 门禁；主进程据此强制校验） */
export type ExplorerWriteOptions = {
	/** 参考根键（主项目不写） */
	rootKey?: string;
	/** 只读 glob 配置（与渲染端判定同口径） */
	readonlyGlobs?: { include: string[]; exclude: string[] };
};

/**
 * 构造写类通道 options：参考根键与只读 glob 按需写入，均无时返回 undefined。
 * @param params 本树根信息与只读 glob 配置
 */
export function buildExplorerWriteOptions(params: {
	/** 是否主项目根 */
	isMain: boolean;
	/** 生效根键 */
	rootKey: string;
	/** 只读 glob 配置（include 为空不启用） */
	readonlyGlobs?: ExplorerReadonlyGlobs;
}): ExplorerWriteOptions | undefined {
	const { isMain, rootKey, readonlyGlobs } = params;
	/** 组装结果 */
	const options: ExplorerWriteOptions = {};
	if (!isMain) {
		options.rootKey = rootKey;
	}
	if (readonlyGlobs && readonlyGlobs.include.length > 0) {
		options.readonlyGlobs = {
			include: [...readonlyGlobs.include],
			exclude: [...readonlyGlobs.exclude],
		};
	}
	return options.rootKey || options.readonlyGlobs ? options : undefined;
}

/** 跳过原因 → i18n 键（未知原因回落通用文案） */
const IMPORT_SKIPPED_REASON_KEYS: Record<string, string> = {
	'network-path': 'explorer.skippedReason.network-path',
	'name-conflict': 'explorer.skippedReason.name-conflict',
	'name-unavailable': 'explorer.skippedReason.name-unavailable',
	'path-not-found': 'explorer.skippedReason.path-not-found',
	'invalid-copy-target': 'explorer.skippedReason.invalid-copy-target',
	'invalid-entry-name': 'explorer.skippedReason.invalid-entry-name',
	'same-path': 'explorer.skippedReason.same-path',
};

/** 路径归一化（反斜杠 → 正斜杠） */
export function normPath(p: string): string {
	return p.replace(/\\/g, '/');
}

/** 本根目录拼接子项相对路径（根目录为空串时不带前导斜杠） */
export function childRelOf(destDirRel: string, name: string): string {
	return destDirRel ? `${destDirRel}/${name}` : name;
}

/** 单条路径重映射：条目本身精确匹配；目录时其下子路径按前缀映射 */
export function remapOne(p: string, oldRel: string, newRel: string, isDir: boolean): string | null {
	const np = normPath(p);
	const old = normPath(oldRel).replace(/\/+$/, '');
	const nw = normPath(newRel).replace(/\/+$/, '');
	if (np === old) {
		return nw;
	}
	const oldPrefix = `${old}/`;
	if (isDir && np.startsWith(oldPrefix)) {
		return `${nw}/${np.slice(oldPrefix.length)}`;
	}
	return null;
}

/** 汇总导入跳过原因（按原因计数并本地化，未知原因归入通用项） */
export function summarizeSkippedReasons(skipped: ReadonlyArray<{ reason: string }>, t: TFunction): string {
	/** 原因键 → 数量 */
	const counts = new Map<string, number>();
	for (const item of skipped) {
		const key = IMPORT_SKIPPED_REASON_KEYS[item.reason] ?? 'explorer.skippedReason.other';
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	return [...counts.entries()]
		.map(([key, count]) => t(key, { count }))
		.join(t('explorer.skippedReasonSeparator'));
}

/**
 * explorerRowPolicy — 资源管理器行级策略纯函数（只读 glob 判定与未保存修改判定）。
 * 由挂载层组装成 ExplorerTree 的 isReadonlyRow / isRowDirty 入参。
 */

import { isReadonlyByGlobs } from './explorerReadonly';

/** 行策略所需的最小行形状 */
export type ExplorerPolicyRow = {
	node: { rel: string; kind: 'file' | 'dir'; rootKey: string };
};

/** 行策略所需的最小标签形状 */
export type ExplorerPolicyTab = {
	/** 归属根键（缺省主根） */
	rootKey?: string;
	/** 根内相对路径 */
	filePath: string;
	/** 未保存标记 */
	dirty?: boolean;
	/** 未保存草稿缓冲 */
	draft?: string;
};

/** 主根键（与 workspaceFolders.MAIN_ROOT_KEY 一致，避免纯函数依赖运行时模块） */
const MAIN_ROOT = 'main';

/**
 * 只读 glob 判定：命中 readonlyInclude 且未命中 readonlyExclude 视为只读。
 * @param row 目标行
 * @param include 只读 glob 列表
 * @param exclude 只读豁免 glob 列表
 */
export function isRowReadonlyByGlobs(
	row: ExplorerPolicyRow,
	include: readonly string[],
	exclude: readonly string[],
): boolean {
	// info 统一走只读判定实现（自身或祖先命中 include 且未被 exclude 豁免）
	return isReadonlyByGlobs(row.node.rel, row.node.kind === 'dir', { include, exclude });
}

/** 相对路径归一（去空白 + 反斜杠转正斜杠） */
function normalizeRel(path: string): string {
	return path.trim().replace(/\\/g, '/');
}

/**
 * 未保存判定：同根下该行（文件自身或目录后代）存在脏标签。
 * @param row 目标行
 * @param tabs 打开标签清单
 */
export function isRowDirtyByOpenTabs(row: ExplorerPolicyRow, tabs: readonly ExplorerPolicyTab[]): boolean {
	const rel = row.node.rel.replace(/\\/g, '/');
	// 根行不承载未保存标记（根级批量语义由标签分节表达）
	if (!rel || tabs.length === 0) {
		return false;
	}
	const rootKey = row.node.rootKey || MAIN_ROOT;
	const prefix = `${rel}/`;
	return tabs.some((tab) => {
		if (!(tab.dirty === true || typeof tab.draft === 'string')) {
			return false;
		}
		if ((tab.rootKey || MAIN_ROOT) !== rootKey) {
			return false;
		}
		const path = normalizeRel(tab.filePath);
		if (!path) {
			return false;
		}
		return path === rel || path.startsWith(prefix);
	});
}

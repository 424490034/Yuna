/**
 * explorerUndoCore — 撤销/重做记录器的公共底座：fs 逆动作封装、路径工具、提示通道。
 *
 * 记录器与批量记录器共用本模块，避免重复实现通道调用与提示文案。
 */

import type { TFunction } from '../i18n';

/** fs 通道返回结构（仅取本域关心的字段） */
export type FsResult = { ok?: boolean; rel?: string; newRel?: string; error?: string };

/** 路径重映射对（相对路径 → 新相对路径） */
export type ExplorerUndoRemapPair = { rel: string; newRel: string; isDir: boolean };

/** 记录器依赖 */
export type ExplorerUndoRecorderDeps = {
	/** 渲染进程 shell API */
	shell: NonNullable<Window['yunaShell']>;
	/** 翻译函数 */
	t: TFunction;
	/** 本树所属根键（日志条目归属） */
	rootKey: string;
	/** 参考根附加参数（主根缺省） */
	rootOptions?: { rootKey: string };
	/** 失败提示通道 */
	notifyError: (msg: string) => void;
	/** 成功提示通道 */
	notifyInfo: (msg: string) => void;
	/** git 状态刷新 */
	refreshGit: () => void | Promise<unknown>;
	/** 打开标签路径重映射（重命名/移动的撤销重做同步编辑器） */
	remapTabs: (pairs: ExplorerUndoRemapPair[]) => void;
	/** 打开标签移除（撤销新建/复制/导入时关闭已打开的副本） */
	removeTabs: (rels: string[]) => void;
};

/** fs 逆动作封装（撤销/重做共用） */
export type ExplorerUndoFs = {
	/** 删除条目（目录递归删除） */
	removeEntry: (rel: string) => Promise<boolean>;
	/** 创建条目 */
	createEntry: (rel: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 重命名条目（返回新相对路径，失败 null） */
	renameEntry: (rel: string, nextName: string) => Promise<string | null>;
	/** 移动条目（返回移动后相对路径，失败 null） */
	moveEntry: (srcRel: string, destDirRel: string, nextName: string) => Promise<string | null>;
	/** 复制条目（返回复制后相对路径，失败 null） */
	copyEntry: (srcRel: string, destDirRel: string, nextName: string) => Promise<string | null>;
	/** 批量删除并同步标签（仅对成功条目生效，返回是否全部成功） */
	removeMany: (rels: string[]) => Promise<boolean>;
};

/** 记录器提示通道（成功/失败文案统一出口） */
export type ExplorerUndoReporter = {
	/** 撤销成功提示 */
	undoDone: (label: string) => void;
	/** 重做成功提示 */
	redoDone: (label: string) => void;
	/** 撤销失败提示 */
	undoError: () => void;
	/** 重做失败提示 */
	redoError: () => void;
};

/** 取相对路径的父目录（根级返回空串） */
export function parentRelOf(rel: string): string {
	const idx = rel.lastIndexOf('/');
	return idx > 0 ? rel.slice(0, idx) : '';
}

/** 取相对路径末段名称 */
export function baseNameOf(rel: string): string {
	const idx = rel.lastIndexOf('/');
	return idx >= 0 ? rel.slice(idx + 1) : rel;
}

/** 目标目录拼接子项相对路径（根目录为空串时不带前导斜杠） */
export function childRelOf(destDirRel: string, name: string): string {
	return destDirRel ? `${destDirRel}/${name}` : name;
}

/**
 * 创建 fs 逆动作封装。
 * @param deps 记录器依赖
 * @returns fs 逆动作集合
 */
export function createExplorerUndoFs(deps: ExplorerUndoRecorderDeps): ExplorerUndoFs {
	const { shell, rootOptions, refreshGit, removeTabs } = deps;

	/** fs 通道调用（参考根附加参数挂在末尾） */
	const invokeFs = (channel: string, ...args: unknown[]): Promise<unknown> =>
		rootOptions ? shell.invoke(channel, ...args, rootOptions) : shell.invoke(channel, ...args);

	/** 删除条目（目录递归删除） */
	const removeEntry = async (rel: string): Promise<boolean> => {
		const r = (await invokeFs('fs:removeEntry', rel)) as FsResult | undefined;
		return r?.ok === true;
	};

	/** 创建条目 */
	const createEntry = async (rel: string, kind: 'file' | 'dir'): Promise<boolean> => {
		const r = (await invokeFs('fs:createEntry', rel, kind)) as FsResult | undefined;
		return r?.ok === true;
	};

	/** 重命名条目 */
	const renameEntry = async (rel: string, nextName: string): Promise<string | null> => {
		const r = (await invokeFs('fs:renameEntry', rel, nextName)) as FsResult | undefined;
		return r?.ok ? r.newRel ?? rel : null;
	};

	/** 移动条目 */
	const moveEntry = async (srcRel: string, destDirRel: string, nextName: string): Promise<string | null> => {
		const r = (await invokeFs('fs:moveEntry', srcRel, destDirRel, nextName)) as FsResult | undefined;
		return r?.ok ? r.rel ?? childRelOf(destDirRel, nextName) : null;
	};

	/** 复制条目 */
	const copyEntry = async (srcRel: string, destDirRel: string, nextName: string): Promise<string | null> => {
		const r = (await invokeFs('fs:copyEntry', srcRel, destDirRel, nextName)) as FsResult | undefined;
		return r?.ok ? r.rel ?? childRelOf(destDirRel, nextName) : null;
	};

	/** 批量删除并同步标签（仅对成功条目生效） */
	const removeMany = async (rels: string[]): Promise<boolean> => {
		/** 已成功删除的相对路径 */
		const removed: string[] = [];
		for (const rel of rels) {
			if (await removeEntry(rel)) {
				removed.push(rel);
			}
		}
		if (removed.length > 0) {
			removeTabs(removed);
			await refreshGit();
		}
		return removed.length === rels.length;
	};

	return { removeEntry, createEntry, renameEntry, moveEntry, copyEntry, removeMany };
}

/**
 * 创建提示通道。
 * @param t 翻译函数
 * @param notifyError 失败提示通道
 * @param notifyInfo 成功提示通道
 * @returns 提示通道
 */
export function createExplorerUndoReporter(
	t: TFunction,
	notifyError: (msg: string) => void,
	notifyInfo: (msg: string) => void
): ExplorerUndoReporter {
	return {
		undoDone: (label) => notifyInfo(t('explorer.undoDone', { label })),
		redoDone: (label) => notifyInfo(t('explorer.redoDone', { label })),
		undoError: () => notifyError(t('explorer.errUndo')),
		redoError: () => notifyError(t('explorer.errRedo')),
	};
}

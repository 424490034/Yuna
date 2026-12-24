/**
 * useExplorerCreateRename — 资源管理器新建与重命名写操作（含只读门禁与多级路径）。
 */

import { translateFsError } from '../fsErrorText';
import type { ExplorerMutationContext } from './explorerMutationContext';

/** 新建/重命名写操作 */
export type ExplorerCreateRenameMutations = {
	/** 创建条目（文件/文件夹；支持多级路径） */
	createEntry: (parentRel: string, name: string, kind: 'file' | 'dir') => Promise<boolean>;
	/** 重命名条目（同目录内） */
	rename: (rel: string, isDir: boolean, nextName: string) => Promise<boolean>;
};

/**
 * 创建新建/重命名写操作。
 * @param ctx 共享上下文
 */
export function createExplorerCreateRename(ctx: ExplorerMutationContext): ExplorerCreateRenameMutations {
	const { shell, t, writeOptions, notifyError, isReadonlyRel, undoRecorder, refreshGit } = ctx;

	/** 创建条目（文件/文件夹；支持多级路径） */
	const createEntry = async (parentRel: string, name: string, kind: 'file' | 'dir'): Promise<boolean> => {
		const full = parentRel ? `${parentRel}/${name}` : name;
		// info 只读门禁：目标目录或新建条目命中只读规则时拒绝下发
		if (isReadonlyRel(full, kind === 'dir') || (parentRel !== '' && isReadonlyRel(parentRel, true))) {
			notifyError(t('explorer.errTargetReadonly'));
			return false;
		}
		const r = (await shell.invoke('fs:createEntry', full, kind, writeOptions)) as {
			ok?: boolean;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(translateFsError(t, r?.error, 'explorer.errCreate', 'generic'));
			return false;
		}
		// info 成功后记录逆动作（撤销=删除新条目，重做=按原路径重建）
		undoRecorder.recordCreate(parentRel, name, kind);
		await refreshGit();
		return true;
	};

	/** 重命名条目（同目录内） */
	const rename = async (rel: string, isDir: boolean, nextName: string): Promise<boolean> => {
		const next = nextName.trim();
		if (next === '') {
			return false;
		}
		// info 只读门禁：条目本身命中只读规则时拒绝重命名
		if (isReadonlyRel(rel, isDir)) {
			notifyError(t('explorer.errTargetReadonly'));
			return false;
		}
		const r = (await shell.invoke('fs:renameEntry', rel, next, writeOptions)) as {
			ok?: boolean;
			newRel?: string;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(translateFsError(t, r?.error, 'explorer.errRename', 'generic'));
			return false;
		}
		ctx.applyRemap([{ rel, newRel: r.newRel ?? rel, isDir }]);
		// info 成功后记录逆动作（撤销=改回原名，重做=再改新名）
		undoRecorder.recordRename(rel, r.newRel ?? rel, isDir);
		await refreshGit();
		return true;
	};

	return { createEntry, rename };
}

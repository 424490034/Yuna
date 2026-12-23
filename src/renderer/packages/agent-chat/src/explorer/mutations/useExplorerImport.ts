/**
 * useExplorerImport — 仓外条目导入（覆盖白名单、跳过原因汇总、撤销接线）。
 */

import { translateFsError } from '../fsErrorText';
import { readOverwriteNames } from '../importOverwrite';
import type { ExplorerImportOptions } from '../types';
import type { ExplorerMutationContext } from './explorerMutationContext';
import { summarizeSkippedReasons } from './explorerMutationShared';

/** 仓外导入写操作 */
export type ExplorerImportMutations = {
	/** 导入仓外（操作系统）条目到目标目录：复制语义，重名自动增量命名；部分成功也返回 true */
	importEntries: (destDirRel: string, absPaths: string[], options?: ExplorerImportOptions) => Promise<boolean>;
};

/**
 * 创建仓外导入写操作。
 * @param ctx 共享上下文
 */
export function createExplorerImport(ctx: ExplorerMutationContext): ExplorerImportMutations {
	const { shell, t, writeOptions, incrementalNaming, notifyError, notifyInfo, isReadonlyRel, undoRecorder, refreshGit } =
		ctx;

	/**
	 * 导入仓外（操作系统拖入）条目到目标目录：一律复制，重名由主进程按增量命名避让。
	 * 逐项独立成败：全部失败按失败反馈，部分成功按计数反馈，不清空用户操作意图。
	 */
	const importEntries = async (
		destDirRel: string,
		absPaths: string[],
		options?: ExplorerImportOptions
	): Promise<boolean> => {
		// info 空源不发起请求（主进程会以 invalid-import-payload 拒绝，属调用侧错误）
		if (absPaths.length === 0) {
			return false;
		}
		// info 只读门禁：目标目录命中只读规则时拒绝导入
		if (isReadonlyRel(destDirRel, true)) {
			notifyError(t('explorer.errTargetReadonly'));
			return false;
		}
		// info 覆盖白名单：仅确认弹窗展示过的冲突名允许替换，其余保持增量命名/跳过语义
		const overwriteNames = readOverwriteNames(options);
		const r = (await shell.invoke('fs:importEntries', {
			absPaths,
			destDirRel,
			incrementalNaming,
			...(overwriteNames.length > 0 ? { overwriteNames } : {}),
			...(writeOptions ? writeOptions : {}),
		})) as {
			ok?: boolean;
			imported?: Array<{ name: string; rel: string; isDir?: boolean; overwritten?: boolean }>;
			skipped?: Array<{ name: string; reason: string }>;
			error?: string;
		};
		if (!r?.ok) {
			notifyError(translateFsError(t, r?.error, 'explorer.errImport', 'generic'));
			return false;
		}
		const imported = r.imported ?? [];
		const skipped = r.skipped ?? [];
		/** 跳过原因汇总（按原因计数并本地化，向用户说明未导入的具体缘由） */
		const skippedReasons = skipped.length > 0 ? summarizeSkippedReasons(skipped, t) : '';
		if (imported.length === 0) {
			notifyError(
				skipped.length > 0
					? t('explorer.importFailedReasons', { reasons: skippedReasons })
					: t('explorer.errImportEmpty')
			);
			return false;
		}
		notifyInfo(
			skipped.length > 0
				? t('explorer.importedPartialReasons', {
						count: imported.length,
						skipped: skipped.length,
						reasons: skippedReasons,
					})
				: t('explorer.imported', { count: imported.length })
		);
		// info 落点明细回传（外部拖入单个文件时按需自动打开）
		options?.onImported?.(imported);
		// info 覆盖替换的条目不得写入撤销（撤销会删除替换结果且原文件已不可恢复）；纯新增才记录
		const undoRels = imported.filter((item) => item.overwritten !== true).map((item) => item.rel);
		if (skipped.length === 0 && undoRels.length > 0) {
			undoRecorder.recordImport(undoRels);
		}
		await refreshGit();
		return true;
	};

	return { importEntries };
}

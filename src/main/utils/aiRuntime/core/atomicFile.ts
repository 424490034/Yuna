/**
 * atomicFile — 文件与路径的原子替换工具。
 *
 * 写入方先把内容落到目标同级的临时路径，再用一次 rename 发布，读方不会看到半写文件。
 * Windows 在目标被短暂占用时会拒绝覆盖式 rename（EPERM/EACCES/EEXIST）：
 *   - 异步路径用 setTimeout 退避等待，不阻塞事件循环，适合长时间重试；
 *   - 同步薄封装只保留 1~2 次短重试（默认 20ms），避免卡住主线程。
 * 仍失败时改为「旧目标改名备份 → 新目标落地 → 删除备份」，回滚使用独立预算。
 */
import { randomUUID } from 'node:crypto';
import { writeFileAtomic as writeFileAtomicWithRetry } from '@deepseek-ai/dsh-atomic-write';
import fs from 'node:fs';
import path from 'node:path';

import {
	ASYNC_RETRY_BUDGET_MS,
	SYNC_RETRY_BUDGET_MS,
	backupPathFor,
	defaultSleep,
	defaultSleepAsync,
	errorCodeOf,
	isTransientRenameDenial,
	renameWithRetryAsync,
	renameWithRetrySync,
	rollbackError,
	type ReplacePathOptions,
	type RetryContext,
} from './atomicFileRetry';

export type { ReplacePathOptions } from './atomicFileRetry';

/** 原子写文本文件选项（mode/dirMode 由发布文件显式声明） */
export interface WriteFileAtomicallyOptions extends ReplacePathOptions {
	/** 目标文件权限位；缺省沿用普通新文件默认权限 */
	mode?: number;
	/** 新建父目录权限位 */
	dirMode?: number;
}

/**
 * 原子替换目标路径（文件或目录，异步版本）。
 * @param sourcePath 已写好的临时路径
 * @param targetPath 目标路径
 * @param options 替换选项
 */
export async function replacePathAtomically(
	sourcePath: string,
	targetPath: string,
	options: ReplacePathOptions = {},
): Promise<void> {
	const context: RetryContext = {
		platform: options.platform ?? process.platform,
		budgetMs: options.retryBudgetMs ?? ASYNC_RETRY_BUDGET_MS,
		now: options.now ?? Date.now,
	};
	const sleep = options.sleepAsync ?? defaultSleepAsync;

	try {
		await renameWithRetryAsync(sourcePath, targetPath, context, sleep);
		return;
	} catch (error) {
		if (!isTransientRenameDenial(error, context.platform)) {
			throw error;
		}
		// info 目标被占用：改为先备份旧目标，再发布新目标
	}

	const backupPath = backupPathFor(targetPath);
	let movedAside = false;
	try {
		try {
			await renameWithRetryAsync(targetPath, backupPath, context, sleep);
			movedAside = true;
		} catch (error) {
			if (errorCodeOf(error) === 'ENOENT') {
				await renameWithRetryAsync(sourcePath, targetPath, context, sleep);
				return;
			}
			throw error;
		}
		try {
			await renameWithRetryAsync(sourcePath, targetPath, context, sleep);
		} catch (error) {
			if (movedAside) {
				try {
					// info 回滚拥有独立预算：前面的发布预算耗尽不影响这里重试
					await renameWithRetryAsync(backupPath, targetPath, context, sleep);
					movedAside = false;
				} catch (rollbackFailure) {
					throw rollbackError(targetPath, error, rollbackFailure);
				}
			}
			throw error;
		}
	} finally {
		if (movedAside) {
			try {
				await fs.promises.rm(backupPath, { recursive: true, force: true });
			} catch {
				// info 新目标已发布：备份删除失败只残留磁盘占用，不影响替换结果
			}
		}
	}
}

/**
 * 原子替换目标路径（文件或目录，同步薄封装）。
 * 仅做 1~2 次短重试，长重试请使用异步版本。
 * @param sourcePath 已写好的临时路径
 * @param targetPath 目标路径
 * @param options 替换选项
 */
export function replacePathAtomicallySync(
	sourcePath: string,
	targetPath: string,
	options: ReplacePathOptions = {},
): void {
	const context: RetryContext = {
		platform: options.platform ?? process.platform,
		budgetMs: options.syncRetryBudgetMs ?? SYNC_RETRY_BUDGET_MS,
		now: options.now ?? Date.now,
	};
	const sleep = options.sleep ?? defaultSleep;

	try {
		renameWithRetrySync(sourcePath, targetPath, context, sleep);
		return;
	} catch (error) {
		if (!isTransientRenameDenial(error, context.platform)) {
			throw error;
		}
		// info 目标被占用：改为先备份旧目标，再发布新目标
	}

	const backupPath = backupPathFor(targetPath);
	let movedAside = false;
	try {
		try {
			renameWithRetrySync(targetPath, backupPath, context, sleep);
			movedAside = true;
		} catch (error) {
			if (errorCodeOf(error) === 'ENOENT') {
				renameWithRetrySync(sourcePath, targetPath, context, sleep);
				return;
			}
			throw error;
		}
		try {
			renameWithRetrySync(sourcePath, targetPath, context, sleep);
		} catch (error) {
			if (movedAside) {
				try {
					// info 回滚拥有独立预算：前面的发布预算耗尽不影响这里重试
					renameWithRetrySync(backupPath, targetPath, context, sleep);
					movedAside = false;
				} catch (rollbackFailure) {
					throw rollbackError(targetPath, error, rollbackFailure);
				}
			}
			throw error;
		}
	} finally {
		if (movedAside) {
			try {
				fs.rmSync(backupPath, { recursive: true, force: true });
			} catch {
				// info 新目标已发布：备份删除失败只残留磁盘占用，不影响替换结果
			}
		}
	}
}

/**
 * 原子写入文本文件（异步版本）。
 * @param filePath 目标文件路径
 * @param content 文本内容
 * @param options 替换选项
 */
export async function writeFileAtomically(
	filePath: string,
	content: string | Uint8Array,
	options: WriteFileAtomicallyOptions = {},
): Promise<void> {
	// info 统一复用跨进程原子发布、权限继承与 Windows 短暂占用重试
	await writeFileAtomicWithRetry(filePath, content, {
		mode: options.mode ?? 0o666,
		...(options.dirMode !== undefined ? { dirMode: options.dirMode } : {}),
	});
}

/**
 * 原子写入文本文件（同步薄封装）。
 * @param filePath 目标文件路径
 * @param content 文本内容
 * @param options 替换选项
 */
export function writeFileAtomicallySync(
	filePath: string,
	content: string,
	options: ReplacePathOptions = {},
): void {
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
	try {
		fs.writeFileSync(tempPath, content, 'utf8');
		replacePathAtomicallySync(tempPath, filePath, options);
	} catch (error) {
		try {
			fs.rmSync(tempPath, { force: true });
		} catch {
			// info 临时文件清理失败：不影响原始错误上报
		}
		throw error;
	}
}

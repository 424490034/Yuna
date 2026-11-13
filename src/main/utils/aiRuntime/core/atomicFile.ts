/**
 * atomicFile — 文件与路径的原子替换工具。
 *
 * 写入方先把内容落到目标同级的临时路径，再用一次 rename 发布，读方不会看到半写文件。
 * Windows 在目标被短暂占用时会拒绝覆盖式 rename（EPERM/EACCES/EEXIST），
 * 这里先做有界退避重试，仍失败时改为「旧目标改名备份 → 新目标落地 → 删除备份」：
 * 新目标发布失败会回滚旧目标，备份删除失败只留下可回收的残留文件。
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** rename 重试总预算（毫秒） */
const RENAME_RETRY_BUDGET_MS = 2_000;

/** 首次重试等待（毫秒） */
const RENAME_RETRY_INITIAL_MS = 5;

/** 单次重试等待上限（毫秒） */
const RENAME_RETRY_MAX_MS = 100;

/** 原子替换选项 */
export interface ReplacePathOptions {
	/** 目标平台（缺省为当前进程平台，供测试注入） */
	platform?: NodeJS.Platform;
	/** rename 重试总预算（毫秒） */
	retryBudgetMs?: number;
	/** 重试等待函数（缺省同步等待，供测试注入） */
	sleep?: (ms: number) => void;
}

/** 读取错误码（非对象或无 code 时返回 undefined） */
function errorCodeOf(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null || !('code' in error)) {
		return undefined;
	}
	const code: unknown = error.code;
	return typeof code === 'string' ? code : undefined;
}

/** 是否为 Windows 上可重试的 rename 拒绝 */
function isTransientRenameDenial(error: unknown, platform: NodeJS.Platform): boolean {
	if (platform !== 'win32') {
		return false;
	}
	const code = errorCodeOf(error);
	return code === 'EPERM' || code === 'EACCES' || code === 'EEXIST';
}

/** 同步等待指定毫秒 */
function defaultSleep(ms: number): void {
	// 主进程内没有可 await 的调用点，用 Atomics.wait 做不占 CPU 的同步等待
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 带退避重试的 rename（仅 Windows 瞬时拒绝会重试） */
function renameWithRetry(
	sourcePath: string,
	targetPath: string,
	options: Required<Pick<ReplacePathOptions, 'platform' | 'sleep'>> & { deadline: number },
): void {
	for (let failures = 0; ; failures += 1) {
		try {
			fs.renameSync(sourcePath, targetPath);
			return;
		} catch (error) {
			if (!isTransientRenameDenial(error, options.platform)) {
				throw error;
			}
			const remaining = options.deadline - Date.now();
			if (remaining <= 0) {
				throw error;
			}
			options.sleep(Math.min(remaining, RENAME_RETRY_MAX_MS, RENAME_RETRY_INITIAL_MS * 2 ** failures));
		}
	}
}

/**
 * 原子替换目标路径（文件或目录）。
 *
 * 源路径必须与目标路径同卷（调用方应把临时产物放在目标同级目录），
 * 这样 rename 才能保证发布动作本身是原子的。
 *
 * @param sourcePath 已写好的临时路径
 * @param targetPath 目标路径
 * @param options 替换选项
 */
export function replacePathAtomicallySync(
	sourcePath: string,
	targetPath: string,
	options: ReplacePathOptions = {},
): void {
	const platform = options.platform ?? process.platform;
	const sleep = options.sleep ?? defaultSleep;
	const budget = options.retryBudgetMs ?? RENAME_RETRY_BUDGET_MS;
	const deadline = Date.now() + budget;
	const renameOptions = { platform, sleep, deadline };

	try {
		renameWithRetry(sourcePath, targetPath, renameOptions);
		return;
	} catch (error) {
		if (!isTransientRenameDenial(error, platform)) {
			throw error;
		}
		// 目标被占用：改为先备份旧目标，再发布新目标
	}

	const backupPath = `${targetPath}.${process.pid}.${randomUUID()}.bak`;
	let movedAside = false;
	try {
		try {
			renameWithRetry(targetPath, backupPath, renameOptions);
			movedAside = true;
		} catch (error) {
			if (errorCodeOf(error) === 'ENOENT') {
				renameWithRetry(sourcePath, targetPath, renameOptions);
				return;
			}
			throw error;
		}
		try {
			renameWithRetry(sourcePath, targetPath, renameOptions);
		} catch (error) {
			if (movedAside) {
				try {
					renameWithRetry(backupPath, targetPath, renameOptions);
					movedAside = false;
				} catch (rollbackError) {
					throw new Error(
						`Failed to replace ${targetPath} and restore the previous copy: ${String(rollbackError)}`,
						{ cause: error },
					);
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
 * 原子写入文本文件。
 *
 * 临时文件与目标同级，写失败会清掉临时文件，目标保持原内容不变。
 *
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

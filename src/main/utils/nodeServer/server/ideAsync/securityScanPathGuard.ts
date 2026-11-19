/**
 * 安全扫描文件守卫：将 SARIF 输入限制在工作区或显式受控目录内，并限制单文件大小。
 *
 * 口径：
 * - 绝对路径直通，相对路径按工作区根拼接；
 * - realpath 后做根包含判定，防止符号链接逃逸；
 * - 路径、类型、大小与读取失败均返回可读错误，不向 RPC 抛出。
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** 单文件大小上限（8 MiB） */
export const SARIF_MAX_FILE_BYTES = 8 * 1024 * 1024;

/** 单批文件数上限 */
export const SARIF_MAX_FILE_COUNT = 50;

/** 提取错误文本 */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 归一化路径键（win32 大小写不敏感；其余平台保持原样） */
function pathKey(value: string): string {
	const normalized = path.resolve(value).replace(/\\/g, '/').replace(/\/+$/, '');
	return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/**
 * 判定目标路径是否位于根目录内（含根本身）。
 * @param root 根目录
 * @param target 目标路径
 */
export function isPathInsideRoot(root: string, target: string): boolean {
	const rootKey = pathKey(root);
	const targetKey = pathKey(target);
	return targetKey === rootKey || targetKey.startsWith(`${rootKey}/`);
}

/** 受控根构造结果 */
export type BuildAllowedRootsResult =
	| { ok: true; roots: string[] }
	| { ok: false; error: string };

/**
 * 构造受控根列表（工作区根在前，额外目录须为绝对路径）。
 * @param input 工作区根与额外受控目录
 */
export function buildAllowedRoots(input: {
	workspaceRoot: string;
	extraRoots?: readonly string[];
}): BuildAllowedRootsResult {
	const workspaceRoot = input.workspaceRoot.trim();
	if (!workspaceRoot || !path.isAbsolute(workspaceRoot)) {
		return { ok: false, error: '工作区根必须是绝对路径' };
	}
	const roots: string[] = [path.resolve(workspaceRoot)];
	const seen = new Set<string>([pathKey(workspaceRoot)]);
	for (const raw of input.extraRoots ?? []) {
		const trimmed = raw.trim();
		if (!trimmed) {
			continue;
		}
		if (!path.isAbsolute(trimmed)) {
			return { ok: false, error: `受控目录必须是绝对路径：${trimmed}` };
		}
		const resolved = path.resolve(trimmed);
		const key = pathKey(resolved);
		if (!seen.has(key)) {
			seen.add(key);
			roots.push(resolved);
		}
	}
	return { ok: true, roots };
}

/** 守卫读取结果 */
export type GuardedFileReadResult =
	| { ok: true; filePath: string; text: string }
	| { ok: false; filePath: string; error: string };

/** 守卫读取输入 */
export interface GuardedFileReadInput {
	/** 输入路径（绝对路径或工作区相对路径） */
	filePath: string;
	/** 工作区根（相对路径拼接基准） */
	workspaceRoot: string;
	/** 允许读取的受控根列表 */
	allowedRoots: readonly string[];
	/** 单文件大小上限（缺省 8 MiB） */
	maxBytes?: number;
}

/** 守卫解析结论：普通文件或目录 */
export type GuardedEntryResult =
	| { ok: true; filePath: string; isDirectory: boolean }
	| { ok: false; filePath: string; error: string };

/** 守卫解析入参（不含大小上限） */
export interface GuardedEntryInput {
	/** 输入路径（绝对路径或工作区相对路径） */
	filePath: string;
	/** 工作区根（相对路径拼接基准） */
	workspaceRoot: string;
	/** 允许访问的受控根列表 */
	allowedRoots: readonly string[];
}

/**
 * 守卫解析路径类型：realpath 后做根包含判定，区分文件与目录。
 * @param input 路径、基准根与受控根
 * @returns 解析结论或可读错误
 */
export async function resolveGuardedEntry(input: GuardedEntryInput): Promise<GuardedEntryResult> {
	const raw = input.filePath.trim();
	if (!raw) {
		return { ok: false, filePath: input.filePath, error: '文件路径为空' };
	}
	const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(input.workspaceRoot, raw);
	let realFilePath: string;
	try {
		realFilePath = await fs.realpath(absolute);
	} catch (error) {
		return { ok: false, filePath: absolute, error: `文件不存在或无法访问：${errorMessage(error)}` };
	}
	const realRoots: string[] = [];
	for (const root of input.allowedRoots) {
		try {
			realRoots.push(await fs.realpath(root));
		} catch (error) {
			return { ok: false, filePath: absolute, error: `受控目录不可访问：${errorMessage(error)}` };
		}
	}
	if (!realRoots.some((root) => isPathInsideRoot(root, realFilePath))) {
		return { ok: false, filePath: absolute, error: '路径不在调用方工作区或受控目录内' };
	}
	try {
		const stat = await fs.stat(realFilePath);
		return { ok: true, filePath: realFilePath, isDirectory: stat.isDirectory() };
	} catch (error) {
		return { ok: false, filePath: absolute, error: `目标状态读取失败：${errorMessage(error)}` };
	}
}

/**
 * 守卫读取单个 SARIF 文件。
 * @param input 路径、基准根、受控根与大小上限
 * @returns 读取文本或可读错误
 */
export async function readSarifFileGuarded(input: GuardedFileReadInput): Promise<GuardedFileReadResult> {
	const raw = input.filePath.trim();
	if (!raw) {
		return { ok: false, filePath: input.filePath, error: '文件路径为空' };
	}
	const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(input.workspaceRoot, raw);
	let realFilePath: string;
	try {
		realFilePath = await fs.realpath(absolute);
	} catch (error) {
		return { ok: false, filePath: absolute, error: `文件不存在或无法访问：${errorMessage(error)}` };
	}
	const realRoots: string[] = [];
	for (const root of input.allowedRoots) {
		try {
			realRoots.push(await fs.realpath(root));
		} catch (error) {
			return { ok: false, filePath: absolute, error: `受控目录不可访问：${errorMessage(error)}` };
		}
	}
	if (!realRoots.some((root) => isPathInsideRoot(root, realFilePath))) {
		return { ok: false, filePath: absolute, error: '路径不在调用方工作区或受控目录内' };
	}
	try {
		const stat = await fs.stat(realFilePath);
		if (!stat.isFile()) {
			return { ok: false, filePath: absolute, error: '目标不是普通文件' };
		}
		const limit = input.maxBytes ?? SARIF_MAX_FILE_BYTES;
		if (stat.size > limit) {
			return {
				ok: false,
				filePath: absolute,
				error: `文件大小 ${stat.size} 字节超过上限 ${limit} 字节`,
			};
		}
		const text = await fs.readFile(realFilePath, 'utf8');
		return { ok: true, filePath: realFilePath, text };
	} catch (error) {
		return { ok: false, filePath: absolute, error: `文件读取失败：${errorMessage(error)}` };
	}
}

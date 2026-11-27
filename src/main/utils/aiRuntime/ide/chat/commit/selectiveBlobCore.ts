/**
 * 选择性提交的 blob 冻结与读取：git 命令执行、HEAD blob 封顶读取、工作区内容冻结为对象库 blob。
 *
 * 整体文件在草稿创建时冻结 before/after blob id，提交时只写冻结的对象；
 * 冻结字节总量受 {@link BlobFreezeBudget} 限制，超出即要求重建草稿重新审阅。
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { buildGitEnv } from '../../../../nodeServer/server/ideAsync/gitRunCore';

/** 文本归属上限；超过按整体文件处理 */
export const MAX_TEXT_BYTES = 4 * 1024 * 1024;
/** 单份草稿冻结的整体文件字节上限 */
export const MAX_DRAFT_FREEZE_BYTES = 8 * 1024 * 1024;
/** 二进制嗅探字节数 */
const BINARY_SNIFF_BYTES = 8000;

/** 整体文件在草稿期冻结的 blob 状态 */
export interface WholeFileState {
	/** 冻结后的 blob 对象 id */
	id: string;
	/** 文件模式（如 100644 / 120000） */
	mode: string;
}

/** git 命令结果 */
export interface GitResult {
	ok: boolean;
	stdout: string;
	stderr: string;
	exitCode: number | null;
}

/** git 原始字节结果 */
export interface GitBufferResult {
	ok: boolean;
	stdout: Buffer;
	stderr: string;
	exitCode: number | null;
}

/** 执行 git 文本命令 */
export function runGitText(cwd: string, args: readonly string[], extraEnv?: NodeJS.ProcessEnv): Promise<GitResult> {
	return new Promise((resolve) => {
		execFile(
			'git',
			[...args],
			{
				cwd,
				env: { ...buildGitEnv(), ...extraEnv },
				encoding: 'utf8',
				maxBuffer: 32 * 1024 * 1024,
				windowsHide: true,
			},
			(error, stdout, stderr) => {
				const code =
					error && typeof (error as { code?: unknown }).code === 'number'
						? ((error as { code?: number }).code ?? null)
						: error
							? null
							: 0;
				resolve({ ok: !error, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), exitCode: code });
			},
		);
	});
}

/** 执行 git 命令并返回原始字节 */
export function runGitBuffer(
	cwd: string,
	args: readonly string[],
	extraEnv?: NodeJS.ProcessEnv,
): Promise<GitBufferResult> {
	return new Promise((resolve) => {
		execFile(
			'git',
			[...args],
			{
				cwd,
				env: { ...buildGitEnv(), ...extraEnv },
				encoding: 'buffer',
				maxBuffer: 64 * 1024 * 1024,
				windowsHide: true,
			},
			(error, stdout, stderr) => {
				const code =
					error && typeof (error as { code?: unknown }).code === 'number'
						? ((error as { code?: number }).code ?? null)
						: error
							? null
							: 0;
				resolve({
					ok: !error,
					stdout: Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? ''),
					stderr: String(stderr ?? ''),
					exitCode: code,
				});
			},
		);
	});
}

/** 文本解码：保留 BOM；二进制或非 UTF-8 返回 undefined 走整体提交 */
export function decodeText(bytes: Buffer): string | undefined {
	if (bytes.byteLength > MAX_TEXT_BYTES || bytes.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
		return undefined;
	}
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch {
		return undefined;
	}
}

/** 草稿整体文件冻结预算 */
export class BlobFreezeBudget {
	private used = 0;

	/** 已使用字节 */
	get usedBytes(): number {
		return this.used;
	}

	/** 预留冻结字节；超出上限时抛错要求重建草稿重新审阅 */
	reserve(bytes: number, rel: string): void {
		if (this.used + bytes > MAX_DRAFT_FREEZE_BYTES) {
			throw new Error(
				`Selective draft freezes whole files up to ${MAX_DRAFT_FREEZE_BYTES / (1024 * 1024)} MiB in memory; adding ${rel} (${bytes} bytes) would exceed it. Reduce the selection and rebuild the draft to re-review.`,
			);
		}
		this.used += bytes;
	}
}

/** HEAD blob 读取结果 */
export interface HeadBlobRead {
	exists: boolean;
	size: number;
	/** 超过封顶或读取失败时为 null */
	bytes: Buffer | null;
	/** 大小超过 MAX_TEXT_BYTES+1，无需解码 */
	oversized: boolean;
}

/** 读取 HEAD 中某路径的 blob，大小以 MAX_TEXT_BYTES+1 封顶；不存在返回 exists=false */
export async function readHeadBlob(topLevel: string, head: string, rel: string): Promise<HeadBlobRead> {
	const spec = `${head}:${rel}`;
	const sizeResult = await runGitText(topLevel, ['cat-file', '-s', spec]);
	const size = Number(sizeResult.stdout.trim());
	if (!sizeResult.ok || !Number.isFinite(size)) {
		return { exists: false, size: 0, bytes: null, oversized: false };
	}
	if (size > MAX_TEXT_BYTES + 1) {
		return { exists: true, size, bytes: null, oversized: true };
	}
	const blob = await runGitBuffer(topLevel, ['cat-file', 'blob', spec]);
	return { exists: true, size, bytes: blob.ok ? blob.stdout : null, oversized: false };
}

/** 按对象名读取 blob，大小以 maxBytes 封顶；超限或读取失败返回 null */
export async function readBlobCapped(topLevel: string, objectish: string, maxBytes = MAX_TEXT_BYTES + 1): Promise<Buffer | null> {
	const sizeResult = await runGitText(topLevel, ['cat-file', '-s', objectish]);
	const size = Number(sizeResult.stdout.trim());
	if (!sizeResult.ok || !Number.isFinite(size) || size > maxBytes) {
		return null;
	}
	const blob = await runGitBuffer(topLevel, ['cat-file', 'blob', objectish]);
	return blob.ok ? blob.stdout : null;
}

/** 解析某提交中路径的 blob id；不存在返回 null */
export async function resolveBlobId(topLevel: string, rev: string, rel: string): Promise<string | null> {
	const result = await runGitText(topLevel, ['rev-parse', '--verify', `${rev}:${rel}`]);
	return result.ok ? result.stdout.trim() : null;
}

/** 树条目 */
export interface TreeEntry {
	mode: string;
	id: string;
}

/** 读取某提交中路径的树条目；不存在返回 null */
export async function readTreeEntry(topLevel: string, rev: string, rel: string): Promise<TreeEntry | null> {
	const result = await runGitText(topLevel, ['ls-tree', '-z', rev, '--', rel]);
	if (!result.ok) {
		return null;
	}
	for (const record of result.stdout.split('\0')) {
		const tab = record.indexOf('\t');
		if (tab < 0 || record.slice(tab + 1) !== rel) {
			continue;
		}
		const [mode, , id] = record.slice(0, tab).split(' ');
		if (mode && id) {
			return { mode, id };
		}
	}
	return null;
}

/** 空树 id：用空索引执行 write-tree，兼容 SHA-1/SHA-256 仓库 */
export async function emptyTreeId(topLevel: string, gitDir: string): Promise<string> {
	const indexFile = path.join(gitDir, `selective-empty-${Date.now().toString(36)}.index`);
	try {
		const result = await runGitText(topLevel, ['write-tree'], { GIT_INDEX_FILE: indexFile });
		if (!result.ok) {
			throw new Error(result.stderr.trim() || 'git write-tree failed for the empty tree.');
		}
		return result.stdout.trim();
	} finally {
		await fs.rm(indexFile, { force: true });
	}
}

/** 两棵树/提交之间改动的路径 */
export async function changedPathsBetween(topLevel: string, base: string, head: string): Promise<string[]> {
	const result = await runGitText(topLevel, ['diff', '--name-only', '-z', '--no-renames', base, head]);
	return result.ok ? result.stdout.split('\0').filter(Boolean) : [];
}

/** 冻结工作区内容：applyFilters 为 true 时按路径属性执行 clean filter/EOL/LFS 语义 */
export async function freezeWorktreeBlob(input: {
	topLevel: string;
	gitDir: string;
	rel: string;
	bytes: Buffer;
	mode: string;
	applyFilters: boolean;
}): Promise<string> {
	const temp = path.join(
		input.gitDir,
		`selective-blob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.tmp`,
	);
	try {
		await fs.writeFile(temp, input.bytes);
		const args = ['hash-object', '-w'];
		if (input.applyFilters) {
			args.push(`--path=${input.rel}`);
		} else {
			args.push('--no-filters');
		}
		args.push(temp);
		const result = await runGitText(input.topLevel, args);
		if (!result.ok || !result.stdout.trim()) {
			throw new Error(`Could not freeze ${input.rel} for the draft: ${result.stderr.trim() || 'git hash-object failed'}`);
		}
		return result.stdout.trim();
	} finally {
		await fs.rm(temp, { force: true });
	}
}

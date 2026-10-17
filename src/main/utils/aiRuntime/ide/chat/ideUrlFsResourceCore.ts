/**
 * 内部 URL 文件资源安全助手：路径安全校验（遍历/逃逸/symlink 包裹）、
 * 目录列表格式化与目录资源构建。
 *
 * skill://、memory://、local:// 等 file-backed scheme 的相对路径解析
 * 统一经本模块校验，确保落盘路径必然留在各自根内。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { InternalResource } from './ideUrlRouterTypes';

/** markdown 文件扩展名集合（contentType 推断用） */
const MARKDOWN_EXTS = new Set(['.md', '.mdx', '.markdown']);

/**
 * 按文件扩展名推断资源内容类型：markdown / JSON / 纯文本。
 * @param filePath 文件路径
 * @returns 内容类型
 */
export function contentTypeForPath(filePath: string): InternalResource['contentType'] {
	// info markdown 扩展名 → text/markdown
	if (MARKDOWN_EXTS.has(path.extname(filePath).toLowerCase())) return 'text/markdown';
	// info json 扩展名 → application/json
	if (path.extname(filePath).toLowerCase() === '.json') return 'application/json';
	return 'text/plain';
}

/**
 * 校验 URL 相对路径安全（禁止绝对路径与 `..` 遍历）。
 * 错误消息携带 scheme 名，调用方原样上抛即可。
 * @param relativePath 待校验相对路径
 * @param scheme 所属 scheme（错误消息用）
 */
export function validateRelativePath(relativePath: string, scheme: string): void {
	// info 绝对路径直接拒绝
	if (path.isAbsolute(relativePath)) {
		throw new Error(`Absolute paths are not allowed in ${scheme}:// URLs`);
	}
	// info 词法归一后任一形态出现 .. 即拒绝
	const normalized = path.normalize(relativePath);
	if (
		relativePath.split(/[\\/]/).includes('..') ||
		normalized.startsWith('..') ||
		normalized.includes('/../') ||
		normalized.includes('/..')
	) {
		throw new Error(`Path traversal (..) is not allowed in ${scheme}:// URLs`);
	}
}

/** 内部 URL 解析逃逸其 scheme 根时抛出。 */
export class UrlContainmentError extends Error {
	// info 错误名固定（instanceof 判定 + 日志识别）
	override name = 'UrlContainmentError';
}

/**
 * 校验 targetPath 为 rootPath 本身或位于其下，否则抛 UrlContainmentError。
 * 错误消息只携带 URL，绝不暴露磁盘路径。
 * @param targetPath 待校验目标路径
 * @param rootPath 根路径
 * @param scheme 所属 scheme
 * @param url 可选原始 URL（错误消息用）
 */
export function ensureWithinRoot(targetPath: string, rootPath: string, scheme: string, url?: string): void {
	if (targetPath !== rootPath && !targetPath.startsWith(`${rootPath}${path.sep}`)) {
		throw new UrlContainmentError(`${scheme}:// URL escapes ${scheme} root${url ? `: ${url}` : ''}`);
	}
}

/**
 * 已 realpath 根下现存目标的 realpath，三层包裹校验（词法目标、真实父目录、真实路径），
 * 防 symlink 逃逸根。目标不存在时返回 undefined；写路径用 ensureCreatableWithinRoot。
 * @param targetPath 词法目标路径
 * @param realRoot 已 realpath 的根
 * @param scheme 所属 scheme
 * @param url 原始 URL（错误消息用）
 * @returns 真实目标路径；目标不存在时 undefined
 */
export async function containedRealPath(
	targetPath: string,
	realRoot: string,
	scheme: string,
	url: string,
): Promise<string | undefined> {
	// info 第一层：词法包裹校验
	ensureWithinRoot(targetPath, realRoot, scheme, url);
	// info 第二层：真实父目录包裹校验（父目录存在时）
	if (targetPath !== realRoot) {
		try {
			ensureWithinRoot(await fs.realpath(path.dirname(targetPath)), realRoot, scheme, url);
		} catch (error) {
			// info 父目录尚不存在（首次写入场景）放行，交由 realpath(target) 判定
			if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
		}
	}
	// info 第三层：目标真实路径包裹校验
	let realTargetPath: string;
	try {
		realTargetPath = await fs.realpath(targetPath);
	} catch (error) {
		if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return undefined;
		throw error;
	}
	ensureWithinRoot(realTargetPath, realRoot, scheme, url);
	return realTargetPath;
}

/**
 * 校验「创建 targetPath（词法上位于已 realpath 根下）」必然留在根内：
 * 途中最深现存条目必须规范解析在根内，且任何条目不得是悬空 symlink
 * （mkdir -p + 写入会跟随其逃出根）。错误只携带 URL；symlink 环与文件祖先 fail-closed。
 * @param targetPath 词法目标路径
 * @param realRoot 已 realpath 的根
 * @param scheme 所属 scheme
 * @param url 原始 URL（错误消息用）
 */
export async function ensureCreatableWithinRoot(
	targetPath: string,
	realRoot: string,
	scheme: string,
	url: string,
): Promise<void> {
	// info 词法包裹校验先行
	ensureWithinRoot(targetPath, realRoot, scheme, url);
	// info 自目标逐级向上找最深现存条目做规范包裹校验
	for (let current = targetPath; ; current = path.dirname(current)) {
		try {
			ensureWithinRoot(await fs.realpath(current), realRoot, scheme, url);
			return;
		} catch (error) {
			const code = (error as NodeJS.ErrnoException)?.code;
			// info symlink 环 fail-closed
			if (code === 'ELOOP') {
				throw new UrlContainmentError(`${scheme}:// URL goes through a symlink loop: ${url}`);
			}
			// info 途中遇到文件（非目录）祖先：明确报错
			if (code === 'ENOTDIR') throw new Error(`${scheme}:// URL goes through a file, not a directory: ${url}`);
			// info 其余非 ENOENT 错误原样上抛
			if (code !== 'ENOENT') throw error;
		}
		// info 当前级若是悬空 symlink：创建会跟随逃逸，拒绝
		let isLink: boolean;
		try {
			isLink = (await fs.lstat(current)).isSymbolicLink();
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
			isLink = false;
		}
		if (isLink) throw new UrlContainmentError(`${scheme}:// URL goes through a dangling symlink: ${url}`);
		// info 已回溯到根或文件系统顶：校验通过
		if (current === realRoot || path.dirname(current) === current) return;
	}
}

/**
 * 纯目录列表格式化：目录优先（`name/`），其后文件，按名字典序；空目录返回占位。
 * @param entries 目录条目
 * @returns 列表文本
 */
export function formatDirectoryListing(entries: ReadonlyArray<{ name: string; isDirectory: boolean }>): string {
	if (entries.length === 0) return '(empty directory)';
	return [...entries]
		.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name))
		.map((e) => `${e.name}${e.isDirectory ? '/' : ''}`)
		.join('\n');
}

/**
 * 为内部 URL handler 解析出的文件系统目录构建文本资源。
 *
 * 资源标记 immutable：read 永不针对目录列表铸造 hashline 编辑锚点，
 * 同 handler 的文件资源仍可编辑。
 * @param url 规范 URL
 * @param directoryPath 目录绝对路径
 * @param notes 可选附加说明
 * @returns 目录列表资源
 */
export async function buildDirectoryResource(
	url: string,
	directoryPath: string,
	notes?: string[],
): Promise<InternalResource> {
	const entries = await fs.readdir(directoryPath, { withFileTypes: true });
	const content = formatDirectoryListing(entries.map((e) => ({ name: e.name, isDirectory: e.isDirectory() })));
	return {
		url,
		content,
		contentType: 'text/plain',
		size: Buffer.byteLength(content, 'utf-8'),
		sourcePath: directoryPath,
		immutable: true,
		...(notes ? { notes } : {}),
	};
}

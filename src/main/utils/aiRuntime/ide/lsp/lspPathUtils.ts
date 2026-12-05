/**
 * lspPathUtils — LSP 路径与 uri 换算。
 *
 * 同一文件可能经符号链接、嵌套 worktree 或以不同大小写拼写被访问；
 * 诊断缓存、增量账本与路由过滤都依赖「同一物理文件得到同一个键」，
 * 因此这里提供 realpath + 平台大小写归一的内部键换算。
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** 文档 uri 换算（file 协议；输入按绝对路径解析） */
export function fileUriOf(absPath: string): string {
	return pathToFileURL(path.resolve(absPath)).toString();
}

/**
 * 去掉 Windows 长路径前缀（realpath 在部分环境返回 `\\?\C:\...`）。
 * @param value 原始路径
 * @returns 去前缀后的路径
 */
function stripLongPathPrefix(value: string): string {
	return value.startsWith('\\\\?\\') ? value.slice(4) : value;
}

/**
 * 解析路径的真实位置；目标不存在或无法解析时退回绝对路径。
 * @param absPath 绝对或相对路径
 * @returns 真实绝对路径
 */
export function realPathOrSelf(absPath: string): string {
	const resolved = path.resolve(absPath);
	let real: string;
	try {
		real = fs.realpathSync.native(resolved);
	} catch {
		try {
			real = fs.realpathSync(resolved);
		} catch {
			return resolved;
		}
	}
	return stripLongPathPrefix(real);
}

/**
 * LSP 模块内部统一的文件键：真实路径 + 平台大小写 + 正斜杠。
 * Windows 大小写不敏感，需折叠大小写，避免同一文件跨 checkout/worktree 出现两个键。
 * @param absPath 绝对或相对路径
 * @returns 规范化键
 */
export function canonicalLspPath(absPath: string): string {
	const normalized = realPathOrSelf(absPath).replace(/\\/g, '/');
	return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

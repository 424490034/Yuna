/**
 * lspPathUtils — LSP 路径与 uri 换算。
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** 文档 uri 换算（file 协议；输入按绝对路径解析） */
export function fileUriOf(absPath: string): string {
	return pathToFileURL(path.resolve(absPath)).toString();
}

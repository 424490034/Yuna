/**
 * extensionIconClient — 本地扩展清单 icon → data URL 解析（既有 extensions RPC 通道）。
 *
 * 探测顺序：清单 icon 字段（package.json）→ 常见缺省名 icon.png/icon.svg。
 * 全部未命中返回 null（调用方降级占位）。
 */

import { axiosInstance } from '../../vendor/renderer/packages/ide/src/config/setupAxios';
import { NodeIPCServerUrl } from '../../vendor/renderer/packages/ide/src/consts/request';

/** RPC 响应基础形状 */
interface RpcResp {
	ok?: boolean;
	error?: string;
}

/** pathInfo 响应条目 */
interface PathInfoResp extends RpcResp {
	info?: { exists?: boolean; isDirectory?: boolean };
}

/** fileContent 响应条目 */
interface FileContentResp extends RpcResp {
	file?: { content?: string; encoding?: 'base64' | 'utf8' };
}

/** 调用扩展 RPC（ok:false 抛错，调用方静默降级） */
async function callRpc<T extends RpcResp>(body: Record<string, unknown>): Promise<T> {
	const response = await axiosInstance.post(NodeIPCServerUrl.IdeExtensionsRpc, body);
	return response.data as T;
}

/** 探测扩展内相对路径是否存在且为文件 */
async function pathExists(id: string, relative: string): Promise<boolean> {
	const resp = await callRpc<PathInfoResp>({
		action: 'extensions:pathInfo',
		payload: { id, path: relative },
	});
	return resp.info?.exists === true && resp.info?.isDirectory === false;
}

/** 读取扩展内文件为 data URL（非二进制/读失败返回 null） */
async function readFileAsDataUrl(id: string, relative: string): Promise<string | null> {
	const resp = await callRpc<FileContentResp>({
		action: 'extensions:fileContent',
		payload: { id, path: relative },
	});
	const file = resp.file;
	if (!file?.content || file.encoding !== 'base64') {
		return null;
	}
	const mime = relative.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : 'image/png';
	return `data:${mime};base64,${file.content}`;
}

/**
 * 解析本地扩展清单 icon 为 data URL：
 * 先读 package.json 取 icon 字段，未声明时探测 icon.png/icon.svg 缺省名。
 */
export async function getExtensionIconDataUrl(id: string): Promise<string | null> {
	// 清单 icon 字段（utf8 文本；解析失败忽略）
	try {
		const manifest = await callRpc<FileContentResp>({
			action: 'extensions:fileContent',
			payload: { id, path: 'package.json' },
		});
		if (manifest.file?.encoding === 'utf8' && manifest.file.content) {
			const parsed = JSON.parse(manifest.file.content) as { icon?: unknown };
			if (typeof parsed.icon === 'string' && parsed.icon && (await pathExists(id, parsed.icon))) {
				const url = await readFileAsDataUrl(id, parsed.icon);
				if (url) {
					return url;
				}
			}
		}
	} catch {
		// 清单不可读：继续走缺省名探测
	}
	// 常见缺省名探测
	for (const candidate of ['icon.png', 'icon.svg']) {
		if (await pathExists(id, candidate)) {
			const url = await readFileAsDataUrl(id, candidate);
			if (url) {
				return url;
			}
		}
	}
	return null;
}

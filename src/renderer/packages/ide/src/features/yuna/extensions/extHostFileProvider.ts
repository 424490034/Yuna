/**
 * extHostFileProvider — 扩展文件的按需文件系统（与 VS Code web 宿主同口径）。
 *
 * 官方注册实现（`@codingame/monaco-vscode-api/extensions.js` 的 `registerExtension`）把扩展位置定为
 * `extension-file://<id>/<params.path>`（`path` 缺省 `/extension`），而 `registerFileUrl(p, url)`
 * 登记的 URI 就是 `joinPath(location, p)`。本仓库显式传 `path = '/<version>'`，故扩展文件 URI 恒为
 * `extension-file://<id>/<version>/<relative>`（authority 即扩展 id）。
 *
 * VS Code 从不遍历扩展目录：扩展代码只取入口点一个文件，其余文件（语法 / 主题 / 图标 / nls）
 * 由文件服务按需读取。故此处为 `extension-file` 方案注册一个只读 provider，经 nodeServer 按需取文件——
 * 注册阶段既不再枚举目录，也不再逐个登记文件地址（消除逐文件登记的同步开销）。
 */
import {
	FilePermission,
	FileSystemProviderError,
	FileSystemProviderErrorCode,
	FileType,
	InMemoryFileSystemProvider,
	registerCustomProvider,
} from '@codingame/monaco-vscode-files-service-override';
import type { IStat } from '@codingame/monaco-vscode-files-service-override';

/** 扩展文件方案名（与官方 `CustomSchemas.extensionFile` 一致） */
export const EXT_FILE_SCHEME = 'extension-file';

/** 扩展文件 URI 的解析结果 */
export interface ExtFileUriParts {
	/** 扩展 id（URI authority） */
	id: string;
	/** 扩展内相对路径（根目录为空串） */
	relative: string;
}

/** 扩展内路径信息（与主进程 `statExtensionPath` 的返回形态一致） */
export interface ExtPathInfo {
	/** 路径是否存在 */
	exists: boolean;
	/** 是否为目录 */
	isDirectory: boolean;
	/** 字节大小（目录为 0） */
	size: number;
	/** 目录下的子项（文件为空数组） */
	children: Array<{ name: string; isDirectory: boolean }>;
}

/** provider 的按需解析依赖（由扩展宿主引导注入） */
export interface ExtFileProviderDeps {
	/** 读取扩展内某路径的信息（文件大小 / 是否目录 / 子项） */
	statPath(id: string, relative: string): Promise<ExtPathInfo>;
	/** 构造扩展文件的按需读取地址（指向 nodeServer 的原始字节 GET 端点） */
	fileUrl(id: string, relative: string): string;
}

/**
 * 解析 `extension-file://<id>/<version>/<relative>`。
 *
 * URI 第一段路径是版本段（本仓库注册时传入），其余为扩展内相对路径；
 * authority 缺失或路径为空时返回 null（非本宿主登记的资源）。
 */
export function parseExtensionFileUri(resource: { authority: string; path: string }): ExtFileUriParts | null {
	if (!resource.authority) {
		return null;
	}
	const segments = resource.path.replace(/^\/+/, '').split('/').filter((segment) => segment.length > 0);
	if (segments.length === 0) {
		return null;
	}
	return { id: resource.authority, relative: segments.slice(1).join('/') };
}

/** 按需只读文件系统：stat / readdir 走 RPC，readFile 走原始字节 GET 端点 */
class ExtHostLazyFileProvider extends InMemoryFileSystemProvider {
	/** 按需解析依赖 */
	private readonly deps: ExtFileProviderDeps;

	constructor(deps: ExtFileProviderDeps) {
		super();
		this.deps = deps;
	}

	/** 解析 URI 并取路径信息；非法路径或不存在一律按 FileNotFound 抛错（宿主据此判定文件缺失） */
	private async resolve(resource: { authority: string; path: string }): Promise<{
		parts: ExtFileUriParts;
		info: ExtPathInfo;
	}> {
		const parts = parseExtensionFileUri(resource);
		if (!parts) {
			throw FileSystemProviderError.create(
				`扩展文件路径不合法：${resource.path}`,
				FileSystemProviderErrorCode.FileNotFound
			);
		}
		const info = await this.deps.statPath(parts.id, parts.relative).catch(() => null);
		if (!info?.exists) {
			throw FileSystemProviderError.create(
				`扩展文件不存在：${resource.path}`,
				FileSystemProviderErrorCode.FileNotFound
			);
		}
		return { parts, info };
	}

	/** 路径信息（目录大小为 0；权限只读） */
	override async stat(resource: { authority: string; path: string }): Promise<IStat> {
		const { info } = await this.resolve(resource);
		return {
			type: info.isDirectory ? FileType.Directory : FileType.File,
			ctime: 0,
			mtime: 0,
			size: info.isDirectory ? 0 : info.size,
			permissions: FilePermission.Readonly,
		};
	}

	/** 目录子项（非目录按 FileNotADirectory 抛错） */
	override async readdir(resource: { authority: string; path: string }): Promise<[string, FileType][]> {
		const { info } = await this.resolve(resource);
		if (!info.isDirectory) {
			throw FileSystemProviderError.create(
				`不是目录：${resource.path}`,
				FileSystemProviderErrorCode.FileNotADirectory
			);
		}
		return info.children.map(
			(child): [string, FileType] => [child.name, child.isDirectory ? FileType.Directory : FileType.File]
		);
	}

	/** 文件字节（按需经 nodeServer 原始字节端点取用，不做 base64 包装） */
	override async readFile(resource: { authority: string; path: string }): Promise<Uint8Array> {
		const { parts } = await this.resolve(resource);
		const response = await fetch(this.deps.fileUrl(parts.id, parts.relative));
		if (!response.ok) {
			throw FileSystemProviderError.create(
				`读取扩展文件失败：${resource.path}`,
				FileSystemProviderErrorCode.FileNotFound
			);
		}
		return new Uint8Array(await response.arrayBuffer());
	}
}

/** 是否已注册（`registerCustomProvider` 须在宿主 initialize 之前调用且只调用一次） */
let providerRegistered = false;

/**
 * 为 `extension-file` 方案注册按需只读 provider。
 *
 * 必须在宿主 `initialize()` 之前调用（文件服务的 provider 在服务创建时定型），且幂等。
 */
export function registerExtFileProvider(deps: ExtFileProviderDeps): void {
	if (providerRegistered) {
		return;
	}
	providerRegistered = true;
	registerCustomProvider(
		EXT_FILE_SCHEME,
		new ExtHostLazyFileProvider(deps) as unknown as Parameters<typeof registerCustomProvider>[1]
	);
}

/** 供测试复位注册标记（生产不调用） */
export function resetExtFileProviderForTest(): void {
	providerRegistered = false;
}

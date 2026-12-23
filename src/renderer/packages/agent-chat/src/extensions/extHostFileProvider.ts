/**
 * extHostFileProvider — 扩展文件的按需读取能力（与 VS Code web 宿主同口径）。
 *
 * 官方注册实现（`@codingame/monaco-vscode-api/extensions.js` 的 `registerExtension`）把扩展位置定为
 * `extension-file://<id>/<params.path>`（`path` 缺省 `/extension`）。VS Code 从不遍历扩展目录：
 * 扩展代码只取入口点一个文件，其余文件（语法 / 主题 / 图标 / nls）由文件服务按需读取。
 * 本模块即提供「按需读取已安装扩展文件」的能力（经 nodeServer 取字节），避免注册阶段枚举目录。
 *
 * **实现方式是扩展官方 provider 的能力，而不是替换它**：`extension-file` 方案由官方
 * `RegisteredFileSystemProvider`（`@codingame/monaco-vscode-files-service-override` 内私有实例）承载，
 * 内置系统扩展（`vscode.css` / `vscode.typescript` 等）的语法、语言配置、nls 全部登记在它里面。
 * 而该方案**无法再注册第二个 provider**：
 * - `IFileService.registerProvider(scheme, provider)` 对已存在的 scheme 抛 `already registered`；
 * - 官方唯一的「覆盖」入口 `registerCustomProvider(scheme, provider)` 内部带 `checkServicesNotInitialized()`，
 *   只能在服务初始化前调用，而那时又取不到官方实例（服务尚未构造）。
 * 故若用任一方式顶替该方案，官方 provider 即被孤儿化：内置扩展文件全部读不到 → 语法装载失败 →
 * 编辑器所有 token 退化为同一颜色（实测：语法定义登记 39 条，但 `_languageToScope` 为空、
 * `_scopeRegistry` 仅 1 条，`createGrammar` 抛 `No TM Grammar registered for this language`）。
 *
 * 因此这里改为：**在服务就绪后取回官方 provider 实例，把它的 stat / readdir / readFile 扩展为
 * 「官方优先、未命中回落按需读取」**。官方已登记的资源（内置扩展）行为不变；官方未登记的资源
 * （已安装扩展）由本模块按需提供。scheme 归属与官方 provider 实例均保持不变，宿主不会初始化失败。
 *
 * **磁盘注册扩展（Node 进程宿主）另需补 `file` 方案**：这类扩展以真实磁盘目录注册（宿主才能
 * `require` 入口），官方按扩展位置拼出的资源地址是 `file://<扩展目录>/...`。渲染层跑在 http 页面上，
 * `file` 方案只有内存 delegate（实测 `InMemoryFileSystemProvider`，读盘必然 `FileNotFound`）——
 * 于是扩展声明的**注入语法**（如 styled-components 的 `styled` 注入 `source.ts`）永远装载失败，
 * 模板串内容始终是字符串 token，而 `editor.quickSuggestions.strings` 默认为 `off`，
 * 表现即「在 styled 模板串里输入属性名不弹补全」。故本模块同时给 `file` 方案补一份
 * 「落在已登记扩展安装目录内 → 按需读取」的回落能力，其余 `file` 路径行为不变。
 */
import {
	FilePermission,
	FileSystemProviderError,
	FileSystemProviderErrorCode,
	FileType,
} from '@codingame/monaco-vscode-files-service-override';
import type { IStat } from '@codingame/monaco-vscode-files-service-override';

/** 扩展文件方案名（与官方 `CustomSchemas.extensionFile` 一致） */
export const EXT_FILE_SCHEME = 'extension-file';

/** 磁盘方案名（Node 进程宿主下扩展 `location` 为真实磁盘路径，资源地址即 `file://`） */
export const DISK_SCHEME = 'file';

/** 扩展文件 URI 的解析结果 */
export interface ExtFileUriParts {
	/** 扩展 id（URI authority） */
	id: string;
	/** 扩展内相对路径（根目录为空串） */
	relative: string;
	/** 归属来源：扩展文件（缺省）或工作区文件 */
	source?: 'extension' | 'workspace';
	/** 工作区文件的绝对路径（source 为 workspace 时可用） */
	absPath?: string;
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

/** 按需解析依赖（由扩展宿主引导注入） */
export interface ExtFileProviderDeps {
	/** 读取扩展内某路径的信息（文件大小 / 是否目录 / 子项） */
	statPath(id: string, relative: string): Promise<ExtPathInfo>;
	/** 构造扩展文件的按需读取地址（指向 nodeServer 的原始字节 GET 端点） */
	fileUrl(id: string, relative: string): string;
	/** 读取工作区某绝对路径的信息（缺省不提供；提供时 `file` 方案回落覆盖工作区路径） */
	statWorkspaceFile?(absPath: string): Promise<ExtPathInfo>;
	/** 构造工作区文件的按需读取地址（缺省不提供） */
	workspaceFileUrl?(absPath: string): string;
}

/** 扩展文件 URI 的最小形态（文件服务传入的资源对象） */
interface ExtFileResource {
	/** URI authority（`extension-file://<id>` 的扩展 id；`file` 方案为空） */
	authority?: string;
	/** URI 路径 */
	path: string;
	/** 平台文件路径（`file` 方案可用时优先使用） */
	fsPath?: string;
}

/** 官方 provider 中本模块需要扩展的方法形态 */
interface PatchedFileProvider {
	stat(resource: ExtFileResource): Promise<IStat>;
	readdir(resource: ExtFileResource): Promise<[string, FileType][]>;
	readFile(resource: ExtFileResource): Promise<Uint8Array>;
	/** `extension-file` 方案的补丁标记（幂等与 HMR 双重保护） */
	__yunaExtFilePatched?: boolean;
	/** `file` 方案的补丁标记（幂等与 HMR 双重保护） */
	__yunaExtDiskPatched?: boolean;
}

/** 文件服务的取 provider 面（官方 `IFileService` 的该方法未在类型面公开） */
interface FileServiceRegistry {
	getProvider(scheme: string): unknown;
}

/** 资源 → 「扩展内位置 + 路径信息」的解析器（两种 scheme 各一份） */
type ExtResourceResolver = (
	deps: ExtFileProviderDeps,
	resource: ExtFileResource
) => Promise<{ parts: ExtFileUriParts; info: ExtPathInfo }>;

/** 磁盘注册扩展的安装目录（归一化绝对路径）→ 扩展 id */
const diskExtensionDirs: Array<{ id: string; dir: string }> = [];

/**
 * 归一化磁盘路径：反斜杠转正斜杠、去首斜杠、统一小写。
 *
 * URI 路径（`/d:/x/y`）与平台路径（`D:\x\y`）形态不同，Windows 盘符大小写亦不敏感，
 * 故两侧统一归一后再比较，避免同一目录因写法不同而匹配不上。
 */
function normalizeDiskPath(value: string): string {
	return value.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

/**
 * 登记磁盘注册扩展的安装目录（Node 进程宿主注册扩展时调用）。
 *
 * 必须在扩展注册进宿主（`deltaExtensions`）之前登记：语法 / 主题等资源由官方在扩展注册后
 * 立即登记进 TextMate / 主题服务，其内容读取发生在首次分词时，届时本表须已能命中。
 */
export function registerDiskExtensionDir(id: string, installPath: string): void {
	const dir = normalizeDiskPath(installPath);
	if (!dir) {
		return;
	}
	const existing = diskExtensionDirs.find((entry) => entry.id === id);
	if (existing) {
		existing.dir = dir;
		return;
	}
	diskExtensionDirs.push({ id, dir });
}

/** 注销磁盘注册扩展的安装目录（卸载 / 禁用后不再回落读取其资源） */
export function forgetDiskExtensionDir(id: string): void {
	const index = diskExtensionDirs.findIndex((entry) => entry.id === id);
	if (index >= 0) {
		diskExtensionDirs.splice(index, 1);
	}
}

/** 工作区根（原始路径；`file://` 方案下工作区文件回落读取的边界） */
const workspaceRoots: string[] = [];

/** 登记/覆盖工作区根（渲染层同步 IDE 工作区时调用；越界路径不回落读取） */
export function registerWorkspaceRoots(roots: readonly string[]): void {
	workspaceRoots.length = 0;
	for (const root of roots) {
		if (typeof root === 'string' && root.trim().length > 0) {
			workspaceRoots.push(root);
		}
	}
}

/** 从资源取原始文件系统路径（优先 fsPath，回落解码 URI 路径） */
function rawFsPathOf(resource: ExtFileResource): string {
	if (typeof resource.fsPath === 'string' && resource.fsPath.length > 0) {
		return resource.fsPath;
	}
	try {
		return decodeURIComponent(resource.path.replace(/^\/+/, ''));
	} catch {
		return resource.path.replace(/^\/+/, '');
	}
}

/**
 * 解析 `file://` 资源为工作区文件（落在任一已登记工作区根内）。
 * 越界返回 null，由官方 provider 原样处理，行为与未接入时一致。
 */
export function resolveWorkspaceFile(resource: ExtFileResource): ExtFileUriParts | null {
	const raw = rawFsPathOf(resource);
	if (!raw) {
		return null;
	}
	const target = normalizeDiskPath(raw);
	const inside = workspaceRoots.some((root) => {
		const rootNorm = normalizeDiskPath(root);
		return target === rootNorm || target.startsWith(`${rootNorm}/`);
	});
	return inside ? { id: '', relative: '', source: 'workspace', absPath: raw } : null;
}

/**
 * 解析 `extension-file://<id>/<version>/<relative>`。
 *
 * URI 第一段路径是版本段（本仓库注册时传入），其余为扩展内相对路径；
 * authority 缺失或路径为空时返回 null（非本宿主登记的资源）。
 */
export function parseExtensionFileUri(resource: ExtFileResource): ExtFileUriParts | null {
	if (!resource.authority) {
		return null;
	}
	const segments = resource.path.replace(/^\/+/, '').split('/').filter((segment) => segment.length > 0);
	if (segments.length === 0) {
		return null;
	}
	return { id: resource.authority, relative: segments.slice(1).join('/') };
}

/**
 * 解析 `file://` 资源为「扩展 id + 扩展内相对路径」。
 *
 * 只认落在**已登记安装目录**内的路径（`<extensionsRoot>/<id>/<version>/<relative>`）：
 * 其余路径（工作区文件等）返回 null，由官方 provider 原样处理，行为与未接入时一致。
 */
export function resolveDiskExtensionFile(resource: ExtFileResource): ExtFileUriParts | null {
	const raw = typeof resource.fsPath === 'string' && resource.fsPath.length > 0 ? resource.fsPath : resource.path;
	const path = normalizeDiskPath(raw);
	for (const entry of diskExtensionDirs) {
		if (path === entry.dir) {
			return { id: entry.id, relative: '' };
		}
		if (path.startsWith(`${entry.dir}/`)) {
			return { id: entry.id, relative: path.slice(entry.dir.length + 1) };
		}
	}
	return null;
}

/** 判定错误是否为「文件不存在」（只对该类错误回落，其余原样上抛，避免掩盖真实故障） */
function isFileNotFound(error: unknown): boolean {
	return error instanceof FileSystemProviderError && error.code === FileSystemProviderErrorCode.FileNotFound;
}

/** 构造带方案名的不存在错误 */
function notFound(message: string): FileSystemProviderError {
	return FileSystemProviderError.create(message, FileSystemProviderErrorCode.FileNotFound);
}

/** 校验候选对象能否作为官方 provider 扩展目标（方法齐备才动手） */
function toPatchTarget(candidate: unknown): PatchedFileProvider | null {
	if (!candidate || typeof candidate !== 'object') {
		return null;
	}
	const probe = candidate as Record<string, unknown>;
	const usable =
		typeof probe.stat === 'function' && typeof probe.readdir === 'function' && typeof probe.readFile === 'function';
	return usable ? (candidate as PatchedFileProvider) : null;
}

/** 解析 URI 并取路径信息；非法路径或不存在一律按 FileNotFound 抛错 */
async function resolveExtensionPath(
	deps: ExtFileProviderDeps,
	resource: ExtFileResource
): Promise<{ parts: ExtFileUriParts; info: ExtPathInfo }> {
	const parts = parseExtensionFileUri(resource);
	if (!parts) {
		throw notFound(`扩展文件路径不合法：${resource.path}`);
	}
	const info = await deps.statPath(parts.id, parts.relative).catch(() => null);
	if (!info?.exists) {
		throw notFound(`扩展文件不存在：${resource.path}`);
	}
	return { parts, info };
}

/** 解析磁盘资源并取路径信息；先查已登记扩展目录，再查工作区根；均不命中按 FileNotFound 抛错 */
async function resolveDiskPath(
	deps: ExtFileProviderDeps,
	resource: ExtFileResource
): Promise<{ parts: ExtFileUriParts; info: ExtPathInfo }> {
	// info 扩展目录优先（内置扩展资源多与工作区同盘但不同根）
	const extParts = resolveDiskExtensionFile(resource);
	if (extParts) {
		const extInfo = await deps.statPath(extParts.id, extParts.relative).catch(() => null);
		if (extInfo?.exists) {
			return { parts: extParts, info: extInfo };
		}
	}
	// info 工作区回落（仅在引导注入了工作区读取依赖时启用）
	const wsParts = resolveWorkspaceFile(resource);
	if (wsParts && wsParts.absPath && deps.statWorkspaceFile) {
		const wsInfo = await deps.statWorkspaceFile(wsParts.absPath).catch(() => null);
		if (wsInfo?.exists) {
			return { parts: wsParts, info: wsInfo };
		}
	}
	throw notFound(`磁盘资源不属于已登记扩展或工作区：${resource.path}`);
}

/** 按需路径信息（目录大小为 0；权限只读） */
async function statViaRpc(
	deps: ExtFileProviderDeps,
	resolve: ExtResourceResolver,
	resource: ExtFileResource
): Promise<IStat> {
	const { info } = await resolve(deps, resource);
	return {
		type: info.isDirectory ? FileType.Directory : FileType.File,
		ctime: 0,
		mtime: 0,
		size: info.isDirectory ? 0 : info.size,
		permissions: FilePermission.Readonly,
	};
}

/** 按需目录子项（非目录按 FileNotADirectory 抛错） */
async function readdirViaRpc(
	deps: ExtFileProviderDeps,
	resolve: ExtResourceResolver,
	resource: ExtFileResource
): Promise<[string, FileType][]> {
	const { info } = await resolve(deps, resource);
	if (!info.isDirectory) {
		throw FileSystemProviderError.create(`不是目录：${resource.path}`, FileSystemProviderErrorCode.FileNotADirectory);
	}
	return info.children.map(
		(child): [string, FileType] => [child.name, child.isDirectory ? FileType.Directory : FileType.File]
	);
}

/** 按需文件字节（扩展文件经 nodeServer 原始字节端点；工作区文件经工作区字节端点） */
async function readFileViaRpc(
	deps: ExtFileProviderDeps,
	resolve: ExtResourceResolver,
	resource: ExtFileResource
): Promise<Uint8Array> {
	const { parts } = await resolve(deps, resource);
	// info 工作区文件走工作区字节端点（绝对路径）；扩展文件走扩展字节端点（id + 相对路径）
	const url =
		parts.source === 'workspace'
			? parts.absPath && deps.workspaceFileUrl
				? deps.workspaceFileUrl(parts.absPath)
				: null
			: deps.fileUrl(parts.id, parts.relative);
	if (!url) {
		throw notFound(`读取扩展/工作区文件失败：${resource.path}`);
	}
	const response = await fetch(url);
	if (!response.ok) {
		throw notFound(`读取扩展/工作区文件失败：${resource.path}`);
	}
	return new Uint8Array(await response.arrayBuffer());
}

/** 补丁参数（两种 scheme 共用同一套「官方优先、未命中回落」实现） */
interface PatchProviderOptions {
	/** 目标 scheme */
	scheme: string;
	/** 实例上的补丁标记字段名（幂等与 HMR 保护） */
	marker: '__yunaExtFilePatched' | '__yunaExtDiskPatched';
	/** 资源解析器 */
	resolve: ExtResourceResolver;
	/** 按需读取依赖 */
	deps: ExtFileProviderDeps;
	/** 取不到官方 provider 时的告警文案（说明哪些资源将不可读） */
	warnLabel: string;
}

/**
 * 把官方某 scheme 的 provider 扩展为「官方优先、未命中回落按需读取」。
 *
 * 必须在宿主 `initialize()` **之后**调用：官方实例由文件服务在构造时注册，只有服务就绪后才能取回。
 * 取不到官方实例时不做任何改动（该类资源不可读，但不破坏宿主可用性）。安装是幂等的。
 */
async function patchFileProvider(options: PatchProviderOptions): Promise<boolean> {
	// info 运行时按需导入：本模块在 IDE 入口早期即被加载，静态导入会把官方包牵连进入口依赖图
	const { getService, IFileService } = await import('@codingame/monaco-vscode-api');
	const fileService = (await getService(IFileService)) as unknown as FileServiceRegistry;
	const target = toPatchTarget(fileService.getProvider(options.scheme));
	if (!target) {
		// info 未取到官方 provider 时保持原样：宁可不提供该方案读取，也不替换 scheme 破坏官方资源
		console.warn(`[ext-host] 未取到官方 ${options.scheme} provider，${options.warnLabel} 将不可读`);
		return false;
	}
	if (target[options.marker]) {
		return true;
	}
	// info 官方实现的方法在原型上，绑定后以实例属性覆盖（可按需移除，互不干扰其它实例）
	const proto = Object.getPrototypeOf(target) as PatchedFileProvider;
	const officialStat = proto.stat.bind(target);
	const officialReaddir = proto.readdir.bind(target);
	const officialReadFile = proto.readFile.bind(target);

	target.stat = async (resource) => {
		try {
			return await officialStat(resource);
		} catch (error) {
			if (!isFileNotFound(error)) {
				throw error;
			}
			return await statViaRpc(options.deps, options.resolve, resource);
		}
	};
	target.readdir = async (resource) => {
		try {
			return await officialReaddir(resource);
		} catch (error) {
			if (!isFileNotFound(error)) {
				throw error;
			}
			return await readdirViaRpc(options.deps, options.resolve, resource);
		}
	};
	target.readFile = async (resource) => {
		try {
			return await officialReadFile(resource);
		} catch (error) {
			if (!isFileNotFound(error)) {
				throw error;
			}
			return await readFileViaRpc(options.deps, options.resolve, resource);
		}
	};
	target[options.marker] = true;
	return true;
}

/** `extension-file` 方案是否已安装（安装只做一次；实例上的标记可跨模块重载生效） */
let extensionFileInstalled = false;

/** `file` 方案是否已安装 */
let diskFileInstalled = false;

/**
 * 把官方 `extension-file` provider 扩展为「官方优先、未命中回落按需读取」。
 *
 * 必须在宿主 `initialize()` **之后**调用：官方实例由文件服务在构造时注册，只有服务就绪后才能取回。
 * 取不到官方实例时不做任何改动（扩展文件不可读，但不破坏宿主可用性）。安装是幂等的。
 */
export async function registerExtFileProvider(deps: ExtFileProviderDeps): Promise<void> {
	if (extensionFileInstalled) {
		return;
	}
	extensionFileInstalled = true;
	await patchFileProvider({
		scheme: EXT_FILE_SCHEME,
		marker: '__yunaExtFilePatched',
		resolve: resolveExtensionPath,
		deps,
		warnLabel: '已安装扩展的文件',
	});
}

/**
 * 把官方 `file` provider 扩展为「官方优先、未命中回落按需读取（仅限已登记扩展目录）」。
 *
 * 用于磁盘注册扩展（Node 进程宿主）的资源：其 `location` 为真实磁盘目录，官方按扩展位置拼出的
 * 语法 / 主题 / 语言配置地址都是 `file://`，而渲染层的 `file` 方案只有内存 delegate、读盘必然失败。
 * 非扩展目录的路径不在回落范围内（原样上抛官方错误），故工作区等既有行为不变。安装是幂等的。
 */
export async function registerExtDiskFileProvider(deps: ExtFileProviderDeps): Promise<void> {
	if (diskFileInstalled) {
		return;
	}
	diskFileInstalled = true;
	await patchFileProvider({
		scheme: DISK_SCHEME,
		marker: '__yunaExtDiskPatched',
		resolve: resolveDiskPath,
		deps,
		warnLabel: '磁盘注册扩展的语法 / 主题 / 语言配置',
	});
}

/** 供测试复位安装标记与目录表（生产不调用） */
export function resetExtFileProviderForTest(): void {
	extensionFileInstalled = false;
	diskFileInstalled = false;
	diskExtensionDirs.length = 0;
	workspaceRoots.length = 0;
}

/**
 * extInstallService — 扩展（.vsix）下载与安装编排。
 *
 * 流程：解析下载地址 → 下载到 `.part` → 原子改名落位 → 官方校验值比对 → 解包
 * → 校验顶层 `extension/` 结构 → 解析清单身份 → 原子搬入版本目录。
 * 任一步失败都会清理临时目录并抛错，不留下可被误认的半成品。
 *
 * 安全约束：解包拒绝 zip-slip 与绝对路径条目；清单 `main` 字段必须落在扩展目录内。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { downloadFile, fetchChecksum, removeQuietly, verifyChecksum } from '../lsp/lspDownload';
import type { DownloadProgress } from '../lsp/lspDownload';
import { extractZip } from '../lsp/lspArchive';
import { resolveDownloadUrl } from './extMarketClient';
import { indexActivationEvents } from './extManifest';
import type { ExtActivationIndex, ExtManifest } from './extManifest';
import { resolveExtensionNlsString, resolveExtensionNlsValue } from './extManifestNls';
import { extensionDirUnder, extensionVersionDirUnder, extensionsRootUnder, registryFileUnder } from './extInstallPaths';
import { builtinEntryById, builtinExtensionsRoot, isBuiltinExtensionId } from './extBuiltinExtensions';
import {
	readRegistryCached,
	registryEntryOf,
	removeEntry,
	upsertEntry,
	writeRegistry,
} from './extRegistry';
import type { ExtInstallSource, ExtRegistryEntry, ExtRegistryFile } from './extRegistry';
import { getExtensionEntries, getExtensionManifestSnapshot } from './extManifestSnapshot';
import { resolveInRoot } from '../../../nodeServer/server/ideAsync/workspacePath';

/** 安装依赖集合（便于单测注入替身，避免真实网络） */
export interface ExtInstallDeps {
	/** 下载文件到目标路径 */
	download: (url: string, destPath: string, onProgress?: (progress: DownloadProgress) => void) => Promise<void>;
	/** 拉取官方校验值（可能返回 null） */
	fetchChecksum: (url: string) => Promise<string | null>;
	/** 解包 zip */
	extractZip: (archivePath: string, destDir: string, stripRoot?: boolean) => Promise<void>;
}

/** 默认依赖（真实实现） */
export function createDefaultExtInstallDeps(): ExtInstallDeps {
	return { download: downloadFile, fetchChecksum, extractZip };
}

/** 扩展清单身份信息（contributes 白名单解析属 P2-2 的清单解析任务） */
export interface ExtManifestIdentity {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 发布者 */
	publisher: string;
	/** 扩展名 */
	name: string;
	/** 版本号 */
	version: string;
	/** 入口相对路径（未声明为 null） */
	main: string | null;
}

/** 安装完成的扩展 */
export interface ExtInstalledExtension {
	/** 扩展 id */
	id: string;
	/** 版本号 */
	version: string;
	/** 版本目录绝对路径 */
	dir: string;
	/** 清单身份信息 */
	manifest: ExtManifestIdentity;
}

/** 安装选项 */
export interface ExtInstallOptions {
	/** userData 目录 */
	userDataDir: string;
	/** 进度回调 */
	onProgress?: (progress: DownloadProgress) => void;
	/** 安装依赖（缺省真实实现） */
	deps?: ExtInstallDeps;
	/** 市场源地址（缺省官方源） */
	marketplaceUrl?: string;
}

/** 注册表操作选项（列表 / 启停 / 卸载） */
export interface ExtRegistryOptions {
	/** userData 目录 */
	userDataDir: string;
	/**
	 * 是否补出清单入口点标记（`hasMainEntry` / `hasBrowserEntry`）。
	 *
	 * 需要逐条读扩展目录下的 package.json，故默认关闭：只有扩展宿主引导需要它
	 * （按官方 `extensions.webWorker: 'auto'` 口径判断是否存在浏览器扩展）。
	 */
	withEntryPoints?: boolean;
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取非空字符串字段（缺失或类型不符返回 null） */
function readNonEmptyString(source: Record<string, unknown>, key: string): string | null {
	const value = source[key];
	return typeof value === 'string' && value.length > 0 ? value : null;
}

/** 路径是否存在 */
async function pathExists(target: string): Promise<boolean> {
	try {
		await fsp.access(target);
		return true;
	} catch {
		return false;
	}
}

/** 由下载地址推导官方校验文件地址（Open VSX 约定：与 .vsix 同名的 `.sha256`） */
export function checksumUrlFor(downloadUrl: string): string {
	return downloadUrl.replace(/\.vsix$/i, '.sha256');
}

/** 创建临时工作目录路径（与版本目录同卷，便于后续原子改名） */
function createTempRoot(userDataDir: string): string {
	const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	return path.join(extensionsRootUnder(userDataDir), `.tmp-install-${suffix}`);
}

/** 下载到 `.part` 后原子改名为正式文件名（中断时不会留下可被误认的归档） */
async function downloadAtomically(params: {
	deps: ExtInstallDeps;
	url: string;
	archivePath: string;
	onProgress?: (progress: DownloadProgress) => void;
}): Promise<void> {
	const partPath = `${params.archivePath}.part`;
	await params.deps.download(params.url, partPath, params.onProgress);
	await fsp.rename(partPath, params.archivePath);
}

/** 比对官方校验值（校验源不可达时跳过，不因校验源故障阻断安装） */
async function verifyRemoteChecksum(
	deps: ExtInstallDeps,
	downloadUrl: string,
	archivePath: string
): Promise<void> {
	const expected = await deps.fetchChecksum(checksumUrlFor(downloadUrl));
	if (expected) {
		await verifyChecksum(archivePath, expected);
	}
}

/** 解析扩展目录内 package.json 的身份信息；结构非法或入口越界时抛错 */
export async function readExtensionManifestIdentity(extensionDir: string): Promise<ExtManifestIdentity> {
	const manifestPath = path.join(extensionDir, 'package.json');
	let raw: unknown;
	try {
		raw = JSON.parse(await fsp.readFile(manifestPath, 'utf-8'));
	} catch {
		throw new Error('扩展清单缺失或不是合法 JSON：package.json');
	}
	if (!isRecord(raw)) {
		throw new Error('扩展清单格式非法：根节点不是对象');
	}
	const publisher = readNonEmptyString(raw, 'publisher');
	const name = readNonEmptyString(raw, 'name');
	const version = readNonEmptyString(raw, 'version');
	if (!publisher || !name || !version) {
		throw new Error('扩展清单格式非法：缺少 publisher/name/version');
	}
	const mainRaw = raw.main;
	const main = typeof mainRaw === 'string' && mainRaw.length > 0 ? mainRaw : null;
	if (main && !resolveInRoot(extensionDir, main)) {
		throw new Error(`扩展入口越界：${main}`);
	}
	return { id: `${publisher}.${name}`, publisher, name, version, main };
}

/** 清理同扩展下的其他版本目录（升级即替换：只保留本次安装的版本） */
async function pruneOtherVersions(idDir: string, keepVersion: string): Promise<void> {
	const entries = await fsp.readdir(idDir, { withFileTypes: true }).catch(() => []);
	for (const entry of entries) {
		if (entry.isDirectory() && entry.name !== keepVersion) {
			await removeQuietly(path.join(idDir, entry.name));
		}
	}
}

/** 写入单条注册表项并返回该条目 */
async function writeRegistryEntry(userDataDir: string, entry: ExtRegistryEntry): Promise<ExtRegistryEntry> {
	const filePath = registryFileUnder(userDataDir);
	const state = await readRegistryCached(filePath);
	await writeRegistry(filePath, upsertEntry(state, entry));
	return entry;
}

/** 解包归档、校验结构、解析清单身份并原子搬入版本目录，随后登记注册表 */
async function installArchive(params: {
	archivePath: string;
	options: ExtInstallOptions;
	deps: ExtInstallDeps;
	tmpRoot: string;
	source: ExtInstallSource;
}): Promise<ExtInstalledExtension> {
	const extractDir = path.join(params.tmpRoot, 'extract');
	await params.deps.extractZip(params.archivePath, extractDir, false);
	const extensionDir = path.join(extractDir, 'extension');
	if (!(await pathExists(path.join(extensionDir, 'package.json')))) {
		throw new Error('VSIX 结构非法：顶层缺少 extension/package.json');
	}
	const manifest = await readExtensionManifestIdentity(extensionDir);
	const versionDir = extensionVersionDirUnder(params.options.userDataDir, manifest.id, manifest.version);
	await removeQuietly(versionDir);
	await fsp.mkdir(path.dirname(versionDir), { recursive: true });
	await fsp.rename(extensionDir, versionDir);
	await pruneOtherVersions(extensionDirUnder(params.options.userDataDir, manifest.id), manifest.version);
	await writeRegistryEntry(params.options.userDataDir, {
		id: manifest.id,
		version: manifest.version,
		source: params.source,
		enabled: true,
		status: 'installed',
		installPath: versionDir,
		installedAt: Date.now(),
	});
	return { id: manifest.id, version: manifest.version, dir: versionDir, manifest };
}

/** 从市场安装指定版本的扩展 */
export async function installFromMarket(
	id: string,
	version: string,
	options: ExtInstallOptions
): Promise<ExtInstalledExtension> {
	const deps = options.deps ?? createDefaultExtInstallDeps();
	const downloadUrl = resolveDownloadUrl(id, version, { marketplaceUrl: options.marketplaceUrl });
	const tmpRoot = createTempRoot(options.userDataDir);
	const archivePath = path.join(tmpRoot, 'extension.vsix');
	try {
		await fsp.mkdir(tmpRoot, { recursive: true });
		await downloadAtomically({ deps, url: downloadUrl, archivePath, onProgress: options.onProgress });
		await verifyRemoteChecksum(deps, downloadUrl, archivePath);
		return await installArchive({ archivePath, options, deps, tmpRoot, source: 'open-vsx' });
	} finally {
		await removeQuietly(tmpRoot);
	}
}

/** 从本地 .vsix 文件安装 */
export async function installFromVsix(
	vsixPath: string,
	options: ExtInstallOptions
): Promise<ExtInstalledExtension> {
	const deps = options.deps ?? createDefaultExtInstallDeps();
	const tmpRoot = createTempRoot(options.userDataDir);
	try {
		await fsp.mkdir(tmpRoot, { recursive: true });
		const stat = await fsp.stat(vsixPath).catch(() => null);
		if (!stat || !stat.isFile()) {
			throw new Error(`VSIX 文件不存在：${vsixPath}`);
		}
		return await installArchive({ archivePath: vsixPath, options, deps, tmpRoot, source: 'vsix' });
	} finally {
		await removeQuietly(tmpRoot);
	}
}

/** 列出已安装扩展（注册表 + 内置扩展；注册表缺失或损坏时仅内置扩展） */
export async function listInstalledExtensions(options: ExtRegistryOptions): Promise<ExtRegistryEntry[]> {
	const entries = await readAllEntries(options);
	return options.withEntryPoints === true ? await attachEntryPointFlags(entries, options) : entries;
}

/**
 * 补出清单入口点标记（派生字段，不落盘）。
 *
 * 直接复用清单快照的原文，避免与激活索引/命令/配置扫描重复读取同一份 package.json。
 * 读不到或解析失败时该条不补字段（按「未知」处理），不影响其余条目。
 */
async function attachEntryPointFlags(
	entries: readonly ExtRegistryEntry[],
	options: ExtRegistryOptions,
): Promise<ExtRegistryEntry[]> {
	const snapshot = await getExtensionManifestSnapshot({ userDataDir: options.userDataDir });
	return entries.map((entry) => {
		const parsed = snapshot.rawById.get(entry.id);
		if (!parsed) {
			return entry;
		}
		return {
			...entry,
			hasMainEntry: readNonEmptyString(parsed, 'main') !== null,
			hasBrowserEntry: readNonEmptyString(parsed, 'browser') !== null,
		};
	});
}

/**
 * 全部扩展条目（已装扩展 + 内置扩展）。
 *
 * 内置扩展由应用产物决定（不进注册表，见 extBuiltinExtensions）；注册表中同 id 的条目
 * 只承载用户覆盖（启用位 / 状态）。读取路径统一走本函数，面板、激活索引、宿主注册因此
 * 与已装扩展共用同一口径。
 */
async function readAllEntries(options: ExtRegistryOptions): Promise<ExtRegistryEntry[]> {
	return getExtensionEntries({ userDataDir: options.userDataDir });
}

/**
 * 允许的扩展安装根：userData 托管根 + 应用内置扩展根。
 *
 * 内置扩展位于应用产物目录（与 VS Code 的 `extensions/` 同语义），故沙箱须同时认可该根；
 * 其余路径一律拒绝（禁止越界读取）。
 */
function extensionRoots(options: ExtRegistryOptions): string[] {
	const builtinRoot = builtinExtensionsRoot();
	return builtinRoot
		? [extensionsRootUnder(options.userDataDir), builtinRoot]
		: [extensionsRootUnder(options.userDataDir)];
}

/** 断言 installPath 落在任一允许根内（越界一律拒绝） */
function assertWithinExtensionRoots(entry: ExtRegistryEntry, options: ExtRegistryOptions): void {
	for (const root of extensionRoots(options)) {
		const rel = path.relative(root, entry.installPath);
		if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
			return;
		}
	}
	throw new Error(`扩展安装路径越界：${entry.installPath}`);
}

/**
 * 取可写的注册表基线条目（已装扩展取持久化条目；内置扩展无条目时按定义合成）。
 *
 * 内置扩展的用户覆盖（禁用 / 熔断 / 重启）需要落盘，故写入路径必须先拿到基线；
 * 未安装且非内置时返回 null，由调用方按「扩展未安装」处理。
 */
function mutableEntryBase(state: ExtRegistryFile, id: string): ExtRegistryEntry | null {
	return registryEntryOf(state, id) ?? builtinEntryById(id, builtinExtensionsRoot());
}

/** 递归收集目录内所有文件的相对 POSIX 路径（按字典序稳定排序；目录不可读时为空） */
async function collectFiles(dir: string, prefix = ''): Promise<string[]> {
	const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
	const files: string[] = [];
	for (const entry of entries) {
		const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
		if (entry.isDirectory()) {
			files.push(...(await collectFiles(path.join(dir, entry.name), rel)));
		} else if (entry.isFile()) {
			files.push(rel);
		}
	}
	return files.sort();
}

/** 列出已安装扩展的全部文件（相对版本目录的 POSIX 路径，供渲染层映射为可访问 URL） */
export async function listExtensionFiles(id: string, options: ExtRegistryOptions): Promise<string[]> {
	const entry = (await readAllEntries(options)).find((item) => item.id === id);
	if (!entry) {
		throw new Error(`扩展未安装：${id}`);
	}
	// info 防御性兜底：installPath 来自磁盘注册表（可能被外部篡改），必须落在允许根内，禁止越界读取
	assertWithinExtensionRoots(entry, options);
	return collectFiles(entry.installPath);
}

/** 扩展内路径信息（供宿主文件系统按需解析：stat 与 readdir 合一） */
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

/**
 * 读取扩展内某路径的信息（stat + readdir 合一）。
 *
 * 供宿主文件系统按需解析：宿主只在真正读取某个文件时才问一次，
 * 注册阶段因此不必遍历整个扩展目录（与 VS Code web 宿主同口径）。
 * 越界与未安装一律拒绝；路径缺失返回 `exists:false`（宿主按 FileNotFound 处理），不抛错。
 */
export async function statExtensionPath(
	id: string,
	relativePath: string,
	options: ExtRegistryOptions
): Promise<ExtPathInfo> {
	// info 空相对路径即扩展根目录，用 '.' 走同一条沙箱解析（越界防护与读取文件时一致）
	const target = await resolveExtensionFilePath(id, relativePath || '.', options);
	const stat = await fsp.stat(target).catch(() => null);
	if (!stat) {
		return { exists: false, isDirectory: false, size: 0, children: [] };
	}
	if (!stat.isDirectory()) {
		return { exists: true, isDirectory: false, size: stat.size, children: [] };
	}
	const entries = await fsp.readdir(target, { withFileTypes: true }).catch(() => []);
	return {
		exists: true,
		isDirectory: true,
		size: 0,
		children: entries.map((item) => ({ name: item.name, isDirectory: item.isDirectory() })),
	};
}

/** 扩展文件内容（编码随内容自动判定） */
export interface ExtFileContent {
	/** 内容（utf8 原文或 base64） */
	content: string;
	/** 编码标记 */
	encoding: 'utf8' | 'base64';
}

/** 判定是否为二进制内容（前 8000 字节出现 NUL 即视为二进制） */
function looksBinary(buffer: Buffer): boolean {
	const sample = buffer.subarray(0, 8000);
	return sample.includes(0);
}

/**
 * 解析扩展内单个文件的绝对路径（越界与缺失一律拒绝）。
 *
 * installPath 来自磁盘注册表（可能被外部篡改），必须落在托管根内；
 * 扩展内相对路径经沙箱解析，`../` 与绝对路径一律拒绝（禁止越界读取）。
 */
async function resolveExtensionFilePath(
	id: string,
	relativePath: string,
	options: ExtRegistryOptions
): Promise<string> {
	const entry = (await readAllEntries(options)).find((item) => item.id === id);
	if (!entry) {
		throw new Error(`扩展未安装：${id}`);
	}
	assertWithinExtensionRoots(entry, options);
	const target = resolveInRoot(entry.installPath, relativePath);
	if (!target) {
		throw new Error(`扩展文件路径越界：${relativePath}`);
	}
	return target;
}

/** 读取已安装扩展内单个文件的内容（相对版本目录；越界与缺失一律拒绝） */
export async function readExtensionFile(
	id: string,
	relativePath: string,
	options: ExtRegistryOptions
): Promise<ExtFileContent> {
	const buffer = await fsp.readFile(await resolveExtensionFilePath(id, relativePath, options));
	if (looksBinary(buffer)) {
		return { content: buffer.toString('base64'), encoding: 'base64' };
	}
	return { content: buffer.toString('utf-8'), encoding: 'utf8' };
}

/** 按扩展内相对路径推断响应 MIME 类型（宿主据此解析扩展代码与静态资源） */
function mimeTypeForExtensionFile(relativePath: string): string {
	const lower = relativePath.toLowerCase();
	// info 脚本必须为 JS 类型，否则宿主无法按模块加载
	if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
		return 'text/javascript';
	}
	if (lower.endsWith('.json') || lower.endsWith('.map')) {
		return 'application/json';
	}
	if (lower.endsWith('.css')) {
		return 'text/css';
	}
	if (lower.endsWith('.svg')) {
		return 'image/svg+xml';
	}
	if (lower.endsWith('.html') || lower.endsWith('.htm')) {
		return 'text/html';
	}
	if (lower.endsWith('.png')) {
		return 'image/png';
	}
	if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
		return 'image/jpeg';
	}
	if (lower.endsWith('.gif')) {
		return 'image/gif';
	}
	if (lower.endsWith('.woff2')) {
		return 'font/woff2';
	}
	if (lower.endsWith('.woff')) {
		return 'font/woff';
	}
	if (lower.endsWith('.ttf')) {
		return 'font/ttf';
	}
	return 'text/plain; charset=utf-8';
}

/**
 * 读取扩展文件原始字节与 MIME（供扩展宿主按需 fetch，不做 base64 包装）。
 *
 * 注册阶段只登记 URL 指针、不读内容；宿主加载扩展代码或资源时经 GET 端点按需取用，
 * 因此文件字节不再需要整批经由 JSON-RPC 预读进内存。
 */
export async function readExtensionFileRaw(
	id: string,
	relativePath: string,
	options: ExtRegistryOptions
): Promise<{ buffer: Buffer; mimeType: string }> {
	const buffer = await fsp.readFile(await resolveExtensionFilePath(id, relativePath, options));
	return { buffer, mimeType: mimeTypeForExtensionFile(relativePath) };
}

/** 卸载扩展：沙箱内删除其全部版本目录并移除注册表项（未安装时幂等） */
export async function uninstallExtension(id: string, options: ExtRegistryOptions): Promise<void> {
	// info 内置扩展随应用分发（与 VS Code 的 extensions/ 目录同语义）：产物不可删除，卸载一律拒绝
	if (isBuiltinExtensionId(id)) {
		throw new Error(`内置扩展不可卸载：${id}`);
	}
	const root = extensionsRootUnder(options.userDataDir);
	// info 防御性兜底：id 来自进程间调用，越界形态（../ 等）直接拒绝，禁止删除托管目录之外的内容
	const target = resolveInRoot(root, id);
	if (!target || target === root) {
		throw new Error(`非法的扩展标识：${id}`);
	}
	await removeQuietly(target);
	const filePath = registryFileUnder(options.userDataDir);
	const state = await readRegistryCached(filePath);
	await writeRegistry(filePath, removeEntry(state, id));
}

/**
 * 构建「已启用扩展」的激活事件索引（onLanguage / onCommand / `*`）。
 *
 * 渲染层据此显式激活扩展：b2 路线下扩展宿主与 IDE 自研编辑器各自管理文档模型，
 * 宿主不会自动感知 IDE 打开的语言文件，因此 onLanguage 不会自然触发。
 * 单个扩展清单损坏时跳过该扩展，不使整份索引失效。
 */
export async function buildActivationIndex(options: ExtRegistryOptions): Promise<ExtActivationIndex> {
	return indexActivationEvents(await readEnabledManifests(options));
}

/** 面板命令面板条目（清单声明 + 归属扩展） */
export interface ExtDeclaredCommand {
	/** 命令 id */
	id: string;
	/** 展示标题 */
	title: string;
	/** 归属扩展 id */
	extensionId: string;
}

/** 扩展配置声明条目（P6-2：设置面板展示与修改） */
export interface ExtConfigurationContribution {
	/** 归属扩展 id */
	extensionId: string;
	/** 展示名（缺省回落扩展 id；%NLS% 占位符已解析） */
	title: string;
	/** 属性声明原文（key → schema，结构由设置面板按 JSON Schema 子集消费；%NLS% 已解析） */
	properties: Record<string, unknown>;
	/** 扩展展示名（清单 displayName，未声明为 null） */
	displayName: string | null;
	/** 扩展 logo 相对路径（清单 icon，未声明/越界为 null；经扩展文件端点取字节） */
	icon: string | null;
	/** 扩展版本号 */
	version: string;
}

/**
 * 读取全部「已启用扩展」的解析后清单。
 *
 * 与激活索引同口径：注册表 installPath 来自磁盘，单扩展清单损坏/越界/结构非法时跳过该扩展，
 * 不使整份结果失效。命令面板、设置归口等消费方共用本函数，避免各自重复实现容错。
 */
async function readEnabledManifests(options: ExtRegistryOptions): Promise<ExtManifest[]> {
	const snapshot = await getExtensionManifestSnapshot({ userDataDir: options.userDataDir });
	return snapshot.manifests;
}

/** 列出已启用扩展在清单中声明的全部命令（供 IDE 命令面板发现与执行） */
export async function listDeclaredCommands(options: ExtRegistryOptions): Promise<ExtDeclaredCommand[]> {
	const manifests = await readEnabledManifests(options);
	const result: ExtDeclaredCommand[] = [];
	const seen = new Set<string>();
	for (const manifest of manifests) {
		for (const command of manifest.contributes.commands) {
			if (seen.has(command.command)) {
				continue;
			}
			seen.add(command.command);
			result.push({ id: command.command, title: command.title, extensionId: manifest.id });
		}
	}
	return result;
}

/** 列出已启用扩展的 contributes.configuration 声明（供设置面板归口展示） */
export async function listConfigurationContributions(
	options: ExtRegistryOptions
): Promise<ExtConfigurationContribution[]> {
	const snapshot = await getExtensionManifestSnapshot({ userDataDir: options.userDataDir });
	const result: ExtConfigurationContribution[] = [];
	for (const entry of snapshot.entries) {
		if (!entry.enabled) {
			continue;
		}
		try {
			const manifest = snapshot.manifestsById.get(entry.id);
			if (!manifest) {
				continue;
			}
			const sections = manifest.contributes.configuration;
			if (!Array.isArray(sections) || sections.length === 0) {
				continue;
			}
			const properties: Record<string, unknown> = {};
			for (const section of sections) {
				if (!section || typeof section !== 'object' || Array.isArray(section)) {
					continue;
				}
				const sectionProperties = (section as Record<string, unknown>).properties;
				if (sectionProperties && typeof sectionProperties === 'object' && !Array.isArray(sectionProperties)) {
					Object.assign(properties, sectionProperties as Record<string, unknown>);
				}
			}
			if (Object.keys(properties).length === 0) {
				continue;
			}
			const configuration =
				sections.find(
					(section) => typeof (section as Record<string, unknown>).title === 'string' &&
						String((section as Record<string, unknown>).title).trim()
				) ?? sections[0];
			// info 标题/属性/展示名里的 %NLS% 占位符按扩展目录 nls 表解析（键缺失保留原占位符）
			const [title, resolvedProperties, displayName] = await Promise.all([
				resolveExtensionNlsString(
					entry.installPath,
					typeof configuration.title === 'string' && configuration.title ? configuration.title : manifest.id
				),
				resolveExtensionNlsValue(entry.installPath, properties),
				manifest.displayName
					? resolveExtensionNlsString(entry.installPath, manifest.displayName)
					: Promise.resolve(null),
			]);
			// info icon 必须落在扩展目录内（与 main/语法路径同一沙箱口径），越界视为未声明
			const icon = manifest.icon;
			result.push({
				extensionId: manifest.id,
				title,
				properties: resolvedProperties as Record<string, unknown>,
				displayName,
				icon,
				version: manifest.version,
			});
		} catch {
			// info 单扩展清单不可用（损坏/越界/结构非法）时跳过，不影响其余扩展
		}
	}
	return result;
}

/** 启用/禁用扩展：仅改注册表元数据（状态置 installed/disabled），不删除安装目录 */
export async function setExtensionEnabled(
	id: string,
	enabled: boolean,
	options: ExtRegistryOptions
): Promise<ExtRegistryEntry> {
	const filePath = registryFileUnder(options.userDataDir);
	const state = await readRegistryCached(filePath);
	const current = mutableEntryBase(state, id);
	if (!current) {
		throw new Error(`扩展未安装：${id}`);
	}
	const next: ExtRegistryEntry = { ...current, enabled, status: enabled ? 'installed' : 'disabled' };
	await writeRegistry(filePath, upsertEntry(state, next));
	return next;
}

/**
 * 熔断停用扩展：置状态 `crashed` 且不再启用（仅改注册表元数据，不删除安装目录）。
 *
 * 由崩溃熔断触发（design 第七节第 4 条）：停用后宿主比对会把该扩展移出宿主，
 * 其语言特性与命令贡献随之失效，直至用户手动重启。
 */
export async function markExtensionCrashed(id: string, options: ExtRegistryOptions): Promise<ExtRegistryEntry> {
	const filePath = registryFileUnder(options.userDataDir);
	const state = await readRegistryCached(filePath);
	const current = mutableEntryBase(state, id);
	if (!current) {
		throw new Error(`扩展未安装：${id}`);
	}
	const next: ExtRegistryEntry = { ...current, enabled: false, status: 'crashed' };
	await writeRegistry(filePath, upsertEntry(state, next));
	return next;
}

/** 手动重启扩展：清除崩溃状态并重新启用（面板「重启」入口调用，熔断计数由调用方一并重置） */
export async function restartExtension(id: string, options: ExtRegistryOptions): Promise<ExtRegistryEntry> {
	const filePath = registryFileUnder(options.userDataDir);
	const state = await readRegistryCached(filePath);
	const current = mutableEntryBase(state, id);
	if (!current) {
		throw new Error(`扩展未安装：${id}`);
	}
	const next: ExtRegistryEntry = { ...current, enabled: true, status: 'installed' };
	await writeRegistry(filePath, upsertEntry(state, next));
	return next;
}

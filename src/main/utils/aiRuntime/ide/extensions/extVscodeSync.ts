/**
 * extVscodeSync — 本机 VS Code 已装扩展的扫描与同步（design 第七节第 6 条）。
 *
 * VS Code 的扩展目录里已经是解压后的扩展（不是 .vsix），因此本模块不走下载/解包链路，
 * 只做「扫描候选 → 逐条判定 → 复制到托管根 → 登记注册表（source: 'vscode-sync'）」。
 *
 * 判定口径（用户已确认：跳过的一律如实列出原因，不静默丢弃）：
 * - 已在注册表中的同 id 跳过：不覆盖用户在 Yuna 里已装/已停用的版本；
 * - `engines.vscode` 高于宿主支持的 VS Code 版本时跳过；
 * - 清单缺失/非法、或 id/版本不能安全用作目录名时跳过（防目录穿越）。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import { removeQuietly } from '../lsp/lspDownload';
import { readExtensionManifestIdentity } from './extInstallService';
import { extensionVersionDirUnder, registryFileUnder } from './extInstallPaths';
import { readRegistry, upsertEntry, writeRegistry } from './extRegistry';
import type { ExtRegistryEntry } from './extRegistry';

/**
 * 宿主支持的 VS Code 引擎版本（engines.vscode 的判定基准）。
 *
 * 取值来源：依赖 `@codingame/monaco-vscode-api` 37.3.3 内置的 product 版本
 * （`node_modules/@codingame/monaco-vscode-api/vscode/src/vs/platform/product/common/product.js`），
 * 即扩展宿主实际运行的 VS Code 内核版本。**升级该依赖时必须同步本常量**。
 */
export const HOST_VSCODE_ENGINE_VERSION = '1.138.0';

/** 同步选项 */
export interface ExtVscodeSyncOptions {
	/** VS Code 扩展目录（默认目录或用户选择） */
	sourceDir: string;
	/** Yuna userData 目录（安装产物落点） */
	userDataDir: string;
	/** 引擎判定基准（缺省用 HOST_VSCODE_ENGINE_VERSION，单测可注入） */
	supportedEngine?: string;
	/** 逐条进度回调（每条候选处理完调用一次，供 UI 渲染 x/y 与当前扩展名） */
	onProgress?: (progress: ExtVscodeSyncProgress) => void;
}

/** 同步进度（一条候选处理完即上报，done 从 1 递增到 total） */
export interface ExtVscodeSyncProgress {
	/** 已处理候选数 */
	done: number;
	/** 候选总数 */
	total: number;
	/** 当前候选的扩展 id（清单不可用时为目录名） */
	id: string;
}

/** 候选被跳过的原因 */
export type ExtVscodeSkipReason =
	/** 目录内没有 package.json，不是扩展目录 */
	| 'not-extension-dir'
	/** 清单存在但字段非法 / id 与版本不能安全落盘 */
	| 'invalid-manifest'
	/** 引擎要求高于宿主支持版本 */
	| 'engine-incompatible'
	/** 注册表内已存在同 id 扩展 */
	| 'already-installed';

/** 扫描到的候选扩展 */
export interface ExtVscodeScanItem {
	/** 候选目录绝对路径 */
	dir: string;
	/** 候选目录名 */
	directoryName: string;
	/** 扩展 id（清单非法时为 null） */
	id: string | null;
	/** 版本号（清单非法时为 null） */
	version: string | null;
	/** 清单声明的 engines.vscode（未声明为 null） */
	engine: string | null;
	/** 是否可导入 */
	importable: boolean;
	/** 不可导入原因（可导入时为 null） */
	reason: ExtVscodeSkipReason | null;
}

/** 已导入条目 */
export interface ExtVscodeSyncImported {
	/** 扩展 id */
	id: string;
	/** 版本号 */
	version: string;
	/** 落位后的版本目录 */
	dir: string;
}

/** 被跳过的候选 */
export interface ExtVscodeSyncSkipped {
	/** 候选目录名 */
	directoryName: string;
	/** 候选目录绝对路径 */
	dir: string;
	/** 扩展 id（清单不可用时为 null） */
	id: string | null;
	/** 跳过原因 */
	reason: ExtVscodeSkipReason;
}

/** 导入失败的候选 */
export interface ExtVscodeSyncFailed {
	/** 候选目录名 */
	directoryName: string;
	/** 候选目录绝对路径 */
	dir: string;
	/** 扩展 id（清单不可用时为 null） */
	id: string | null;
	/** 失败原因 */
	error: string;
}

/** 同步结论（供 UI 如实呈现） */
export interface ExtVscodeSyncResult {
	/** 实际扫描的目录 */
	sourceDir: string;
	/** 引擎判定基准 */
	supportedEngine: string;
	/** 候选总数 */
	scanned: number;
	/** 已导入 */
	imported: ExtVscodeSyncImported[];
	/** 已跳过（含原因） */
	skipped: ExtVscodeSyncSkipped[];
	/** 导入失败 */
	failed: ExtVscodeSyncFailed[];
}

/** 目录名可用作路径段的字符集（字母数字开头，随后允许 . _ - +） */
const SAFE_PATH_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;

/** 判定字符串能否安全用作单级目录名（拒绝 `..` 等穿越形态） */
function isSafePathSegment(value: string): boolean {
	return SAFE_PATH_SEGMENT.test(value) && !value.includes('..');
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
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

/** 错误转可读文案 */
function toErrorMessage(error: unknown): string {
	return error instanceof Error && error.message ? error.message : String(error);
}

/** 默认 VS Code 扩展目录（`<home>/.vscode/extensions`，home 由调用方注入便于单测） */
export function defaultVscodeExtensionsDir(homeDir: string): string {
	return path.join(homeDir, '.vscode', 'extensions');
}

/**
 * 判定扩展声明的引擎范围是否被宿主支持。
 *
 * 未声明（null / 空串）视为兼容；范围无法解析时保守放行（由宿主运行时决定是否可激活），
 * 避免因单个扩展的脏字段阻断整次同步。
 */
export function isEngineCompatible(engine: string | null | undefined, targetVersion: string): boolean {
	if (typeof engine !== 'string' || engine.trim().length === 0) {
		return true;
	}
	if (!semver.valid(targetVersion)) {
		return true;
	}
	const range = engine.trim();
	// info semver 对无法解析的范围只返回 false（不抛错），须显式区分「不兼容」与「范围不可解析」
	if (!semver.validRange(range)) {
		return true;
	}
	try {
		return semver.satisfies(targetVersion, range, { includePrerelease: true });
	} catch {
		return true;
	}
}

/** 读取 VS Code 的 `.obsolete` 标记（数组或对象两种历史形态；缺失/损坏时为空集） */
export async function readObsoleteDirs(extensionsDir: string): Promise<Set<string>> {
	try {
		const raw = await fsp.readFile(path.join(extensionsDir, '.obsolete'), 'utf-8');
		const parsed: unknown = JSON.parse(raw);
		if (Array.isArray(parsed)) {
			return new Set(parsed.filter((value): value is string => typeof value === 'string'));
		}
		if (isRecord(parsed)) {
			return new Set(Object.keys(parsed));
		}
		return new Set();
	} catch {
		return new Set();
	}
}

/** 读取清单声明的 engines.vscode（缺失/类型不符/JSON 损坏时返回 null） */
async function readEngineRequirement(manifestPath: string): Promise<string | null> {
	try {
		const parsed: unknown = JSON.parse(await fsp.readFile(manifestPath, 'utf-8'));
		if (!isRecord(parsed) || !isRecord(parsed.engines)) {
			return null;
		}
		const engine = parsed.engines.vscode;
		return typeof engine === 'string' && engine.trim().length > 0 ? engine.trim() : null;
	} catch {
		return null;
	}
}

/** 组装一条候选（清单非法时只保留目录信息） */
function candidateOf(params: {
	dir: string;
	directoryName: string;
	id?: string | null;
	version?: string | null;
	engine?: string | null;
	reason: ExtVscodeSkipReason | null;
}): ExtVscodeScanItem {
	return {
		dir: params.dir,
		directoryName: params.directoryName,
		id: params.id ?? null,
		version: params.version ?? null,
		engine: params.engine ?? null,
		importable: params.reason === null,
		reason: params.reason,
	};
}

/** 判定目录是否为扩展目录（存在 package.json） */
async function isExtensionDir(dir: string): Promise<boolean> {
	return pathExists(path.join(dir, 'package.json'));
}

/** 描述单个候选目录：清单身份 → 目录名安全 → 引擎兼容 */
async function describeCandidate(
	dir: string,
	directoryName: string,
	supportedEngine: string
): Promise<ExtVscodeScanItem> {
	const manifestPath = path.join(dir, 'package.json');
	if (!(await pathExists(manifestPath))) {
		return candidateOf({ dir, directoryName, reason: 'not-extension-dir' });
	}
	let identity: { id: string; version: string };
	try {
		// info 复用安装链路的清单校验口径（publisher/name/version 必填、main 不得越界）
		identity = await readExtensionManifestIdentity(dir);
	} catch {
		return candidateOf({ dir, directoryName, reason: 'invalid-manifest' });
	}
	const engine = await readEngineRequirement(manifestPath);
	if (!isSafePathSegment(identity.id) || !isSafePathSegment(identity.version)) {
		return candidateOf({ dir, directoryName, id: identity.id, version: identity.version, engine, reason: 'invalid-manifest' });
	}
	if (!isEngineCompatible(engine, supportedEngine)) {
		return candidateOf({ dir, directoryName, id: identity.id, version: identity.version, engine, reason: 'engine-incompatible' });
	}
	return candidateOf({ dir, directoryName, id: identity.id, version: identity.version, engine, reason: null });
}

/**
 * 扫描 VS Code 扩展目录，返回候选清单（含不可导入者的原因）。
 *
 * 目录本身即扩展目录时（用户直接选中了某个扩展目录）视作单条候选；
 * 目录不存在时抛错，由调用方转成「未找到 VS Code 扩展目录」的失败态提示。
 */
export async function scanVscodeExtensions(sourceDir: string, supportedEngine: string): Promise<ExtVscodeScanItem[]> {
	const stat = await fsp.stat(sourceDir).catch(() => null);
	if (!stat || !stat.isDirectory()) {
		throw new Error(`未找到 VS Code 扩展目录：${sourceDir}`);
	}
	if (await isExtensionDir(sourceDir)) {
		return [await describeCandidate(sourceDir, path.basename(sourceDir), supportedEngine)];
	}
	const obsolete = await readObsoleteDirs(sourceDir);
	const entries = await fsp.readdir(sourceDir, { withFileTypes: true });
	const items: ExtVscodeScanItem[] = [];
	for (const entry of entries) {
		// info 仅取普通目录：跳过 extensions.json 缓存与 .obsolete 等点文件，跳过已标记废弃的目录
		if (!entry.isDirectory() || entry.name.startsWith('.') || obsolete.has(entry.name)) {
			continue;
		}
		items.push(await describeCandidate(path.join(sourceDir, entry.name), entry.name, supportedEngine));
	}
	return items.sort((left, right) => left.directoryName.localeCompare(right.directoryName));
}

/** 追加一条注册表项（读-改-写，避免覆盖同批其他条目） */
async function appendRegistryEntry(filePath: string, entry: ExtRegistryEntry): Promise<void> {
	const state = await readRegistry(filePath);
	await writeRegistry(filePath, upsertEntry(state, entry));
}

/**
 * 从 VS Code 扩展目录同步扩展。
 *
 * 逐条独立处理：单条失败只记入 `failed` 并清理其半成品目录，不影响其余候选；
 * 已装 id 集合在批次内递增，避免同 id 的多个候选目录重复落盘。
 */
export async function syncExtensionsFromVscode(options: ExtVscodeSyncOptions): Promise<ExtVscodeSyncResult> {
	const supportedEngine = options.supportedEngine ?? HOST_VSCODE_ENGINE_VERSION;
	const candidates = await scanVscodeExtensions(options.sourceDir, supportedEngine);
	const registryPath = registryFileUnder(options.userDataDir);
	const installedIds = new Set(Object.keys((await readRegistry(registryPath)).extensions));
	const result: ExtVscodeSyncResult = {
		sourceDir: options.sourceDir,
		supportedEngine,
		scanned: candidates.length,
		imported: [],
		skipped: [],
		failed: [],
	};
	for (const item of candidates) {
		// info 每条候选处理完（无论导入/跳过/失败）都上报一次进度，UI 的 x/y 才与总数自洽
		const reportProgress = (): void => {
			options.onProgress?.({ done: result.imported.length + result.skipped.length + result.failed.length, total: candidates.length, id: item.id ?? item.directoryName });
		};
		if (item.reason !== null) {
			result.skipped.push({ directoryName: item.directoryName, dir: item.dir, id: item.id, reason: item.reason });
			reportProgress();
			continue;
		}
		const id = item.id as string;
		const version = item.version as string;
		if (installedIds.has(id)) {
			result.skipped.push({ directoryName: item.directoryName, dir: item.dir, id, reason: 'already-installed' });
			reportProgress();
			continue;
		}
		const versionDir = extensionVersionDirUnder(options.userDataDir, id, version);
		try {
			// info 目标目录可能残留上次失败留下的半成品：先清理再整目录复制
			await removeQuietly(versionDir);
			await fsp.mkdir(path.dirname(versionDir), { recursive: true });
			await fsp.cp(item.dir, versionDir, { recursive: true, force: true, dereference: false });
			if (!(await isExtensionDir(versionDir))) {
				throw new Error('复制结果缺少 package.json');
			}
			await appendRegistryEntry(registryPath, {
				id,
				version,
				source: 'vscode-sync',
				enabled: true,
				status: 'installed',
				installPath: versionDir,
				installedAt: Date.now(),
			});
			installedIds.add(id);
			result.imported.push({ id, version, dir: versionDir });
		} catch (error) {
			await removeQuietly(versionDir);
			result.failed.push({ directoryName: item.directoryName, dir: item.dir, id, error: toErrorMessage(error) });
		}
		reportProgress();
	}
	return result;
}

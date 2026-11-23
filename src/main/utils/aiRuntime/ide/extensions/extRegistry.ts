/**
 * extRegistry — 已装扩展注册表（id / 版本 / 来源 / 启用位 / 状态 / 安装路径）。
 *
 * 落盘 `userData/extensions.json`（与安装目录 `userData/extensions/` 同级），
 * 采用「先写临时文件再原子改名」避免半截文件；读取时对损坏内容与非法条目一律回落，
 * 不让脏数据阻断安装与启停（与语言服务器状态文件的容错口径一致）。
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** 扩展来源（`builtin` = 随应用分发的内置扩展，见 extBuiltinExtensions） */
export type ExtInstallSource = 'open-vsx' | 'vsix' | 'vscode-sync' | 'builtin';

/** 扩展状态 */
export type ExtStatus = 'installed' | 'disabled' | 'crashed';

/** 注册表项 */
export interface ExtRegistryEntry {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 已安装版本号 */
	version: string;
	/** 来源 */
	source: ExtInstallSource;
	/** 是否启用 */
	enabled: boolean;
	/** 状态 */
	status: ExtStatus;
	/** 版本目录绝对路径 */
	installPath: string;
	/** 安装时间戳（毫秒） */
	installedAt: number;
	/**
	 * 是否为内置扩展（随应用分发、不可卸载）。
	 *
	 * 派生标记：不落盘，由 `mergeBuiltinEntries` 按来源补出，供面板隐藏卸载入口。
	 */
	isBuiltin?: boolean;
	/**
	 * 清单是否声明 `main` 入口。
	 *
	 * 派生标记：不落盘，仅 `listInstalledExtensions` 带 `withEntryPoints` 时读清单补出，
	 * 与 `hasBrowserEntry` 一起供扩展宿主按官方 `extensions.webWorker: 'auto'` 口径
	 * 判断「是否存在只声明 browser 入口的扩展」。
	 */
	hasMainEntry?: boolean;
	/**
	 * 清单是否声明 `browser` 入口。
	 *
	 * 派生标记：不落盘，仅 `listInstalledExtensions` 带 `withEntryPoints` 时读清单补出。
	 * `hasBrowserEntry` 真、`hasMainEntry` 假即浏览器扩展（只能在浏览器扩展宿主运行）。
	 */
	hasBrowserEntry?: boolean;
}

/** 注册表文件结构 */
export interface ExtRegistryFile {
	/** 结构版本 */
	version: 1;
	/** id → 条目 */
	extensions: Record<string, ExtRegistryEntry>;
}

/** 合法来源集合（含 `builtin`：内置扩展的用户覆盖条目也落在注册表内） */
const SOURCES: readonly ExtInstallSource[] = ['open-vsx', 'vsix', 'vscode-sync', 'builtin'];

/** 合法状态集合 */
const STATUSES: readonly ExtStatus[] = ['installed', 'disabled', 'crashed'];

/** 空白注册表 */
export function createEmptyRegistry(): ExtRegistryFile {
	return { version: 1, extensions: {} };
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

/** 校验并归一化单条注册表项；结构非法返回 null（条目被丢弃而非阻断整表） */
function toRegistryEntry(key: string, raw: unknown): ExtRegistryEntry | null {
	if (!isRecord(raw)) {
		return null;
	}
	const id = readNonEmptyString(raw, 'id');
	const version = readNonEmptyString(raw, 'version');
	const source = readNonEmptyString(raw, 'source');
	const status = readNonEmptyString(raw, 'status');
	const installPath = readNonEmptyString(raw, 'installPath');
	// info id 必须与键一致，避免键值错位导致按 id 查不到或误删他项目录
	if (!id || id !== key || !version || !installPath) {
		return null;
	}
	if (!source || !SOURCES.includes(source as ExtInstallSource)) {
		return null;
	}
	if (!status || !STATUSES.includes(status as ExtStatus)) {
		return null;
	}
	const installedAt = raw.installedAt;
	return {
		id,
		version,
		source: source as ExtInstallSource,
		enabled: raw.enabled === true,
		status: status as ExtStatus,
		installPath,
		installedAt: typeof installedAt === 'number' && Number.isFinite(installedAt) ? installedAt : 0,
	};
}

/** 读取注册表（缺失/损坏/结构非法一律回落空白注册表） */
export async function readRegistry(filePath: string): Promise<ExtRegistryFile> {
	try {
		const raw = await fs.readFile(filePath, 'utf-8');
		const parsed: unknown = JSON.parse(raw);
		if (!isRecord(parsed) || !isRecord(parsed.extensions)) {
			return createEmptyRegistry();
		}
		const extensions: Record<string, ExtRegistryEntry> = {};
		for (const [key, value] of Object.entries(parsed.extensions)) {
			const entry = toRegistryEntry(key, value);
			if (entry) {
				extensions[key] = entry;
			}
		}
		return { version: 1, extensions };
	} catch {
		return createEmptyRegistry();
	}
}

/** 注册表写入代数（进程内单调递增；写入后使既有缓存键失效） */
let registryGeneration = 0;

/** 读取当前注册表写入代数 */
export function getRegistryGeneration(): number {
	return registryGeneration;
}

/** 注册表缓存条目 */
interface RegistryCacheEntry {
	/** 缓存值（注册表对象按只读方式使用） */
	state: ExtRegistryFile;
	/** 最后访问序号（LRU 淘汰依据） */
	lastAccess: number;
}

/** 注册表缓存上限（不同 userData 目录数量有限，超出按最久未用淘汰） */
const MAX_CACHED_REGISTRIES = 8;

/** 注册表缓存表（键含路径、mtime/size 与写入代数） */
const registryCache = new Map<string, RegistryCacheEntry>();

/** 缓存访问序号 */
let registryAccessCounter = 0;

/** 注册表缓存统计（供诊断与测试） */
const registryCacheStats = {
	/** 磁盘读取次数（未命中） */
	diskReads: 0,
	/** 缓存命中次数 */
	hits: 0,
};

/** 读取缓存统计（只读快照） */
export function getRegistryCacheStats(): { diskReads: number; hits: number } {
	return { ...registryCacheStats };
}

/** 复位注册表缓存与统计（测试专用） */
export function resetRegistryCacheForTest(): void {
	registryCache.clear();
	registryCacheStats.diskReads = 0;
	registryCacheStats.hits = 0;
	registryAccessCounter = 0;
}

/** 构造注册表缓存键：路径 + mtime/size + 写入代数（写入后必失效） */
async function buildRegistryCacheKey(filePath: string): Promise<string> {
	const resolved = path.resolve(filePath);
	let stamp = 'missing';
	try {
		const stat = await fs.stat(resolved);
		stamp = `${stat.mtimeMs}:${stat.size}`;
	} catch {
		// info 文件缺失按固定标记缓存，后续创建时 stamp 变化自然失效
	}
	return `${resolved}|${stamp}|${registryGeneration}`;
}

/**
 * 读取注册表（按路径与 mtime/size 缓存）。
 *
 * statPath / 清单扫描会在同一会话内反复读取同一份注册表；
 * 以文件戳与写入代数做键，既避免每文件重读，又在写入或外部修改后正确失效。
 */
export async function readRegistryCached(filePath: string): Promise<ExtRegistryFile> {
	const key = await buildRegistryCacheKey(filePath);
	const cached = registryCache.get(key);
	if (cached) {
		registryAccessCounter += 1;
		cached.lastAccess = registryAccessCounter;
		registryCacheStats.hits += 1;
		return cached.state;
	}
	const state = await readRegistry(filePath);
	registryCacheStats.diskReads += 1;
	registryAccessCounter += 1;
	registryCache.set(key, { state, lastAccess: registryAccessCounter });
	// info 有界缓存：超过上限时淘汰最久未使用的条目
	while (registryCache.size > MAX_CACHED_REGISTRIES) {
		let oldestKey: string | null = null;
		let oldestAccess = Number.POSITIVE_INFINITY;
		for (const [candidateKey, entry] of registryCache) {
			if (entry.lastAccess < oldestAccess) {
				oldestAccess = entry.lastAccess;
				oldestKey = candidateKey;
			}
		}
		if (!oldestKey) {
			break;
		}
		registryCache.delete(oldestKey);
	}
	return state;
}

/** 写入注册表（自动建目录；先写临时文件再原子改名，避免半截文件） */
export async function writeRegistry(filePath: string, state: ExtRegistryFile): Promise<void> {
	await fs.mkdir(path.dirname(filePath), { recursive: true });
	const tmp = `${filePath}.tmp-${process.pid}`;
	await fs.writeFile(tmp, JSON.stringify(state, null, 2), 'utf-8');
	await fs.rename(tmp, filePath);
	// info 写入成功即推进代数：同毫秒内重写也能让缓存键失效
	registryGeneration += 1;
}

/** 合并单条注册表项（返回新对象，不修改入参） */
export function upsertEntry(state: ExtRegistryFile, entry: ExtRegistryEntry): ExtRegistryFile {
	return {
		...state,
		extensions: { ...state.extensions, [entry.id]: { ...state.extensions[entry.id], ...entry } },
	};
}

/** 移除单条注册表项（返回新对象，不修改入参） */
export function removeEntry(state: ExtRegistryFile, id: string): ExtRegistryFile {
	const extensions = { ...state.extensions };
	delete extensions[id];
	return { ...state, extensions };
}

/** 读取单条注册表项（未登记返回 undefined） */
export function registryEntryOf(state: ExtRegistryFile, id: string): ExtRegistryEntry | undefined {
	return state.extensions[id];
}

/** 列出全部注册表项（按 id 升序，便于面板稳定排序） */
export function listEntries(state: ExtRegistryFile): ExtRegistryEntry[] {
	return Object.values(state.extensions).sort((left, right) => left.id.localeCompare(right.id));
}

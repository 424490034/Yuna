/**
 * extManifestSnapshot — 已装扩展清单快照（注册表 + 清单一次读取）。
 *
 * 宿主启动与面板刷新会在同一会话内连续请求激活索引、命令列表与配置声明；
 * 三处若各自遍历注册表并逐条读 `package.json`，同一份清单会被解析多次。
 * 本模块把「注册表条目 + 清单原文 + 解析结果」收敛为一个快照：
 * - 注册表读取走 readRegistryCached（路径 + mtime/size + 写入代数缓存）；
 * - 快照键包含每个安装目录与清单文件的 mtime/size，外部修改清单后自然失效；
 * - 快照数量有界，避免多窗口/多 userData 目录场景下无限增长。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { builtinExtensionsRoot, mergeBuiltinEntries } from './extBuiltinExtensions';
import { listEntries, readRegistryCached, getRegistryGeneration, type ExtRegistryEntry } from './extRegistry';
import { registryFileUnder, extensionsRootUnder } from './extInstallPaths';
import { parseExtensionManifest, type ExtManifest } from './extManifest';

/** 快照读取选项（与扩展注册表操作共用 userData 目录） */
export interface ExtManifestSnapshotOptions {
	/** userData 目录 */
	userDataDir: string;
}

/** 一次扩展清单快照 */
export interface ExtManifestSnapshot {
	/** 注册表合并内置扩展后的全部条目（按 id 升序） */
	entries: ExtRegistryEntry[];
	/** 条目 id → 清单原文（含停用扩展；读不到时缺失） */
	rawById: Map<string, Record<string, unknown>>;
	/** 条目 id → 解析后的清单（仅启用且结构合法的扩展） */
	manifestsById: Map<string, ExtManifest>;
	/** 解析后的清单列表（保持条目顺序，供激活索引/命令面板直接消费） */
	manifests: ExtManifest[];
}

/** 快照缓存条目 */
interface SnapshotCacheEntry {
	/** 快照值 */
	value: ExtManifestSnapshot;
	/** 最后访问序号（LRU 淘汰依据） */
	lastAccess: number;
}

/** 快照缓存上限（按 userData 目录隔离，通常仅 1~2 个） */
const MAX_CACHED_SNAPSHOTS = 4;

/** 快照缓存表（键含注册表代数与全部清单文件戳） */
const snapshotCache = new Map<string, SnapshotCacheEntry>();

/** 快照访问序号 */
let snapshotAccessCounter = 0;

/** 快照统计（供诊断与测试） */
const snapshotStats = {
	/** 实际构建次数（清单读取 + 解析） */
	builds: 0,
	/** 缓存命中次数 */
	hits: 0,
};

/** 读取快照统计（只读快照） */
export function getExtensionSnapshotStats(): { builds: number; hits: number } {
	return { ...snapshotStats };
}

/** 复位快照缓存与统计（测试专用） */
export function resetExtensionSnapshotCacheForTest(): void {
	snapshotCache.clear();
	snapshotStats.builds = 0;
	snapshotStats.hits = 0;
	snapshotAccessCounter = 0;
}

/** 读取文件戳（缺失记为 missing，内容或时间变化即改变缓存键） */
async function statSignature(target: string): Promise<string> {
	try {
		const stat = await fsp.stat(target);
		return `${stat.mtimeMs}:${stat.size}`;
	} catch {
		return 'missing';
	}
}

/** 判断路径是否位于允许读取的扩展根内（与注册表写入路径同一沙箱口径） */
function isInsideExtensionRoot(installPath: string, root: string): boolean {
	const relative = path.relative(root, installPath);
	return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

/** 允许读取清单的根集合：托管扩展根 + 应用内置扩展根 */
function readableExtensionRoots(options: ExtManifestSnapshotOptions): string[] {
	const roots = [extensionsRootUnder(options.userDataDir)];
	const builtinRoot = builtinExtensionsRoot();
	if (builtinRoot) {
		roots.push(builtinRoot);
	}
	return roots;
}

/** 判断条目安装目录是否在允许根内（注册表来自磁盘，需防御越界读取） */
function isReadableEntry(entry: ExtRegistryEntry, roots: readonly string[]): boolean {
	return roots.some((root) => isInsideExtensionRoot(entry.installPath, root));
}

/** 读取清单原文（非对象/损坏返回 null） */
async function readManifestRaw(installPath: string): Promise<Record<string, unknown> | null> {
	try {
		const parsed: unknown = JSON.parse(await fsp.readFile(path.join(installPath, 'package.json'), 'utf-8'));
		if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
			return null;
		}
		return parsed as Record<string, unknown>;
	} catch {
		return null;
	}
}

/**
 * 读取扩展条目（注册表缓存 + 内置扩展合并）。
 *
 * 只依赖注册表文件戳，不读任何扩展清单，供 statPath / 文件列表等只需条目的路径使用。
 */
export async function getExtensionEntries(options: ExtManifestSnapshotOptions): Promise<ExtRegistryEntry[]> {
	const persisted = listEntries(await readRegistryCached(registryFileUnder(options.userDataDir)));
	return mergeBuiltinEntries(persisted, builtinExtensionsRoot());
}

/** 构建快照缓存键：注册表代数/文件戳 + 每个安装目录的清单文件戳 */
async function buildSnapshotKey(
	options: ExtManifestSnapshotOptions,
	entries: readonly ExtRegistryEntry[],
): Promise<string> {
	const parts = [
		path.resolve(options.userDataDir),
		builtinExtensionsRoot() ?? '',
		String(getRegistryGeneration()),
		await statSignature(registryFileUnder(options.userDataDir)),
	];
	for (const entry of entries) {
		const manifestStamp = await statSignature(path.join(entry.installPath, 'package.json'));
		parts.push(`${entry.id}|${entry.installPath}|${entry.enabled ? '1' : '0'}|${manifestStamp}`);
	}
	return parts.join('\n');
}

/** 写入有界快照缓存（超上限淘汰最久未用条目） */
function storeSnapshot(key: string, value: ExtManifestSnapshot): void {
	snapshotAccessCounter += 1;
	snapshotCache.set(key, { value, lastAccess: snapshotAccessCounter });
	while (snapshotCache.size > MAX_CACHED_SNAPSHOTS) {
		let oldestKey: string | null = null;
		let oldestAccess = Number.POSITIVE_INFINITY;
		for (const [candidateKey, entry] of snapshotCache) {
			if (entry.lastAccess < oldestAccess) {
				oldestAccess = entry.lastAccess;
				oldestKey = candidateKey;
			}
		}
		if (!oldestKey) {
			break;
		}
		snapshotCache.delete(oldestKey);
	}
}

/**
 * 获取扩展清单快照（一次读取 + 一次解析，多次复用）。
 *
 * 激活索引、命令面板与配置声明共用本函数；同一份注册表与清单在缓存有效期内只构建一次。
 */
export async function getExtensionManifestSnapshot(
	options: ExtManifestSnapshotOptions,
): Promise<ExtManifestSnapshot> {
	const entries = await getExtensionEntries(options);
	const key = await buildSnapshotKey(options, entries);
	const cached = snapshotCache.get(key);
	if (cached) {
		snapshotAccessCounter += 1;
		cached.lastAccess = snapshotAccessCounter;
		snapshotStats.hits += 1;
		return cached.value;
	}
	snapshotStats.builds += 1;
	const roots = readableExtensionRoots(options);
	const rawById = new Map<string, Record<string, unknown>>();
	const manifestsById = new Map<string, ExtManifest>();
	for (const entry of entries) {
		// info 越界安装目录不读取清单（与文件读取路径同一防御口径）
		if (!isReadableEntry(entry, roots)) {
			continue;
		}
		const raw = await readManifestRaw(entry.installPath);
		if (!raw) {
			continue;
		}
		rawById.set(entry.id, raw);
		if (!entry.enabled) {
			continue;
		}
		try {
			manifestsById.set(entry.id, parseExtensionManifest(raw, entry.installPath));
		} catch {
			// info 单扩展清单结构非法时跳过，不影响其余扩展
		}
	}
	const value: ExtManifestSnapshot = {
		entries,
		rawById,
		manifestsById,
		manifests: [...manifestsById.values()],
	};
	storeSnapshot(key, value);
	return value;
}

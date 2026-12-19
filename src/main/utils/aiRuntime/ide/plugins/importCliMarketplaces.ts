/**
 * importCliMarketplaces — 从编码 CLI 已知市场配置导入插件市场源
 *
 * 策略（软导入，单源失败不阻断，只读 CLI 配置不回写）：
 *   1. 读取 <home>/.claude/plugins/known_marketplaces.json（CLI 原生市场配置）
 *   2. installLocation 本地物化存在 → directory 源原位接入（零网络请求）
 *   3. installLocation 缺失时回落到 CLI 市场缓存目录（marketplaces/<name>）
 *   4. 无本地物化 → 按 CLI source 类型映射 github/git/url/directory 源走常规添加
 *   5. IDE 已存在同名市场或已登记同口径市场则跳过（幂等，可重复触发）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	addLocalDirectoryMarketplace,
	addMarketplaceFromInput,
	loadKnownMarketplaces,
} from './marketplaceStore';
import { resolveMarketplaceManifestPathSync } from './pluginFs';
import type { MarketplaceSource } from './marketplaceSources';

/** CLI known_marketplaces.json 条目（仅取导入所需字段，宽松解析） */
interface CliMarketplaceEntry {
	/** CLI 源描述（source.source 区分 github/git/url/directory/file） */
	source?: {
		source?: unknown;
		repo?: unknown;
		url?: unknown;
		path?: unknown;
		ref?: unknown;
	};
	/** 本地物化位置（github/git 源 clone 后的完整仓库目录） */
	installLocation?: unknown;
}

/** 导入结果（imported 非空时调用方刷新面板） */
export interface CliMarketplaceImportResult {
	/** 成功导入的市场（mode: local=本地原位接入 / remote=远程物化） */
	imported: Array<{ name: string; mode: 'local' | 'remote' }>;
	/** 导入失败的市场（含原因，软失败不抛错） */
	failed: Array<{ name: string; error: string }>;
	/** 幂等跳过项（已存在同名或已登记同口径） */
	skipped: Array<{ name: string; reason: 'already-exists' | 'duplicate-source' }>;
}

/** 导入选项（缺省读当前用户家目录） */
export interface CliMarketplaceImportOptions {
	/** 模拟家目录（测试注入；缺省 os.homedir） */
	homeDir?: string;
}

/** 展开 CLI 配置中的 ~ 路径（Windows/Linux 均兼容） */
function expandHomePath(input: string, homeDir: string): string {
	if (input === '~') {
		return homeDir;
	}
	if (input.startsWith('~/') || input.startsWith('~\\')) {
		return path.join(homeDir, input.slice(2));
	}
	return input;
}

/** 读取 CLI 已知市场映射（文件不存在/解析失败返回空表） */
function readCliKnownMarketplaces(homeDir: string): Record<string, CliMarketplaceEntry> {
	const configPath = path.join(homeDir, '.claude', 'plugins', 'known_marketplaces.json');
	try {
		const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as unknown;
		if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
			return {};
		}
		return raw as Record<string, CliMarketplaceEntry>;
	} catch {
		return {};
	}
}

/** 判断本地目录是否为可用市场（目录存在且能定位到清单文件） */
function isMaterializedMarketplaceDir(dir: string): boolean {
	try {
		return fs.existsSync(dir) && fs.statSync(dir).isDirectory() && Boolean(resolveMarketplaceManifestPathSync(dir));
	} catch {
		return false;
	}
}

/** 读取市场清单声明名（目录不可读/缺名返回 null） */
function readMarketplaceName(dir: string): string | null {
	const manifestPath = resolveMarketplaceManifestPathSync(dir);
	if (!manifestPath) {
		return null;
	}
	try {
		const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf-8').replace(/^\uFEFF/, '')) as { name?: unknown };
		return typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null;
	} catch {
		return null;
	}
}

/** 本地市场候选路径：installLocation 优先，其次 CLI 市场缓存目录 */
function resolveLocalCandidate(cliName: string, entry: CliMarketplaceEntry, homeDir: string): string {
	const installLocation =
		typeof entry.installLocation === 'string' ? expandHomePath(entry.installLocation.trim(), homeDir) : '';
	if (installLocation && isMaterializedMarketplaceDir(installLocation)) {
		return installLocation;
	}
	const fallback = path.join(homeDir, '.claude', 'plugins', 'marketplaces', cliName);
	return isMaterializedMarketplaceDir(fallback) ? fallback : '';
}

/** 市场源去重键（本地按绝对路径，远程按类型 + 地址 + 引用） */
function sourceKeyOf(kind: string, address: string, ref?: string): string {
	return ref ? `${kind}:${address}#${ref}` : `${kind}:${address}`;
}

/** 已登记市场 → 去重键集合 */
function collectExistingSourceKeys(
	known: ReturnType<typeof loadKnownMarketplaces>,
): Set<string> {
	const keys = new Set<string>();
	for (const entry of Object.values(known)) {
		const source: MarketplaceSource | undefined = entry?.source;
		if (!source) {
			continue;
		}
		if (source.kind === 'directory') {
			keys.add(sourceKeyOf('dir', path.resolve(source.path)));
		} else if (source.kind === 'file') {
			keys.add(sourceKeyOf('file', path.resolve(source.path)));
		} else if (source.kind === 'github') {
			keys.add(sourceKeyOf('github', source.repo, source.ref));
		} else if (source.kind === 'git') {
			keys.add(sourceKeyOf('git', source.url, source.ref));
		} else if (source.kind === 'url') {
			keys.add(sourceKeyOf('url', source.url));
		}
	}
	return keys;
}

/** 导入主入口：遍历 CLI 已知市场逐源导入（幂等） */
export async function importCliMarketplaces(
	options: CliMarketplaceImportOptions = {},
): Promise<CliMarketplaceImportResult> {
	const homeDir = options.homeDir ?? os.homedir();
	const imported: CliMarketplaceImportResult['imported'] = [];
	const failed: CliMarketplaceImportResult['failed'] = [];
	const skipped: CliMarketplaceImportResult['skipped'] = [];
	const known = readCliKnownMarketplaces(homeDir);
	if (Object.keys(known).length === 0) {
		return { imported, failed, skipped };
	}
	const existing = loadKnownMarketplaces();
	const existingNames = new Set(Object.keys(existing));
	const existingSourceKeys = collectExistingSourceKeys(existing);
	for (const [cliName, entry] of Object.entries(known)) {
		if (!entry || typeof entry !== 'object') {
			continue;
		}
		try {
			// info 本地物化优先：CLI 已 clone 的市场目录原位接入（零网络）
			const localDir = resolveLocalCandidate(cliName, entry, homeDir);
			if (localDir) {
				const manifestName = readMarketplaceName(localDir);
				// info 同名市场已登记：幂等跳过，避免覆盖用户配置
				if (manifestName && existingNames.has(manifestName)) {
					skipped.push({ name: manifestName, reason: 'already-exists' });
					continue;
				}
				const localKey = sourceKeyOf('dir', path.resolve(localDir));
				if (existingSourceKeys.has(localKey)) {
					skipped.push({ name: manifestName ?? cliName, reason: 'duplicate-source' });
					continue;
				}
				const added = await addLocalDirectoryMarketplace(localDir);
				imported.push({ name: added.name, mode: 'local' });
				existingNames.add(added.name);
				existingSourceKeys.add(sourceKeyOf('dir', path.resolve(localDir)));
				continue;
			}

			// info 无本地物化：按 CLI source 类型映射为 IDE 市场源
			const src = entry.source ?? {};
			const kind = typeof src.source === 'string' ? src.source : '';
			const ref = typeof src.ref === 'string' && src.ref.trim() ? src.ref.trim() : undefined;
			if (kind === 'github' && typeof src.repo === 'string' && src.repo.trim()) {
				const repo = src.repo.trim();
				const key = sourceKeyOf('github', repo, ref);
				if (existingSourceKeys.has(key)) {
					skipped.push({ name: cliName, reason: 'duplicate-source' });
					continue;
				}
				const added = await addMarketplaceFromInput(repo);
				imported.push({ name: added.name, mode: 'remote' });
				existingNames.add(added.name);
				existingSourceKeys.add(key);
			} else if ((kind === 'git' || kind === 'url') && typeof src.url === 'string' && src.url.trim()) {
				const url = src.url.trim();
				const key = sourceKeyOf(kind, url, ref);
				if (existingSourceKeys.has(key)) {
					skipped.push({ name: cliName, reason: 'duplicate-source' });
					continue;
				}
				const added = await addMarketplaceFromInput(url);
				imported.push({ name: added.name, mode: 'remote' });
				existingNames.add(added.name);
				existingSourceKeys.add(key);
			} else if (kind === 'directory' && typeof src.path === 'string' && src.path.trim()) {
				const dir = expandHomePath(src.path.trim(), homeDir);
				if (!isMaterializedMarketplaceDir(dir)) {
					failed.push({ name: cliName, error: 'marketplace-manifest-not-found' });
					continue;
				}
				const manifestName = readMarketplaceName(dir);
				if (manifestName && existingNames.has(manifestName)) {
					skipped.push({ name: manifestName, reason: 'already-exists' });
					continue;
				}
				const key = sourceKeyOf('dir', path.resolve(dir));
				if (existingSourceKeys.has(key)) {
					skipped.push({ name: manifestName ?? cliName, reason: 'duplicate-source' });
					continue;
				}
				const added = await addLocalDirectoryMarketplace(dir);
				imported.push({ name: added.name, mode: 'local' });
				existingNames.add(added.name);
				existingSourceKeys.add(key);
			} else {
				failed.push({ name: cliName, error: 'unsupported-source' });
			}
		} catch (err) {
			failed.push({ name: cliName, error: err instanceof Error ? err.message : String(err) });
		}
	}
	return { imported, failed, skipped };
}

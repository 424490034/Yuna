/**
 * importCliMarketplaces — 从编码 CLI（Claude Code）已知市场配置导入插件市场源
 *
 * 策略（软导入，单源失败不阻断，只读 CLI 配置不回写）：
 *   1. 读取 ~/.claude/plugins/known_marketplaces.json（CLI 原生市场配置）
 *   2. installLocation 本地物化存在 → directory 源原位接入（零网络请求，国内裸网络可用）
 *   3. 无本地物化 → 按 CLI source 类型映射 github/git/url/directory 源走常规添加
 *   4. IDE 已存在同名市场则跳过（幂等，可重复触发）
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

/** CLI known_marketplaces.json 条目（仅取导入所需字段，宽松解析） */
interface CliMarketplaceEntry {
	/** CLI 源描述（source.source 区分 github/git/url/directory/file） */
	source?: {
		source?: unknown;
		repo?: unknown;
		url?: unknown;
		path?: unknown;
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
}

/** 展开 CLI 配置中的 ~ 路径（Windows/Linux 均兼容） */
function expandHomePath(input: string): string {
	if (input === '~') {
		return os.homedir();
	}
	if (input.startsWith('~/') || input.startsWith('~\\')) {
		return path.join(os.homedir(), input.slice(2));
	}
	return input;
}

/** 读取 CLI 已知市场映射（文件不存在/解析失败返回空表） */
function readCliKnownMarketplaces(): Record<string, CliMarketplaceEntry> {
	const configPath = path.join(os.homedir(), '.claude', 'plugins', 'known_marketplaces.json');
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
	return fs.existsSync(dir) && fs.statSync(dir).isDirectory() && Boolean(resolveMarketplaceManifestPathSync(dir));
}

/** 导入主入口：遍历 CLI 已知市场逐源导入（幂等） */
export async function importCliMarketplaces(): Promise<CliMarketplaceImportResult> {
	const imported: CliMarketplaceImportResult['imported'] = [];
	const failed: CliMarketplaceImportResult['failed'] = [];
	const known = readCliKnownMarketplaces();
	if (Object.keys(known).length === 0) {
		return { imported, failed };
	}
	const existingNames = new Set(Object.keys(loadKnownMarketplaces()));
	for (const [cliName, entry] of Object.entries(known)) {
		if (!entry || typeof entry !== 'object') {
			continue;
		}
		try {
			// info 幂等：IDE 已有同名市场则跳过
			if (existingNames.has(cliName)) {
				continue;
			}
			// info 本地物化优先：CLI 已 clone 的市场目录原位接入（零网络）
			const installLocation =
				typeof entry.installLocation === 'string' ? expandHomePath(entry.installLocation.trim()) : '';
			if (installLocation && isMaterializedMarketplaceDir(installLocation)) {
				const added = await addLocalDirectoryMarketplace(installLocation);
				imported.push({ name: added.name, mode: 'local' });
				continue;
			}
			// info 无本地物化：按 CLI source 类型映射为 IDE 市场源
			const src = entry.source ?? {};
			const kind = typeof src.source === 'string' ? src.source : '';
			if (kind === 'github' && typeof src.repo === 'string' && src.repo.trim()) {
				const added = await addMarketplaceFromInput(src.repo.trim());
				imported.push({ name: added.name, mode: 'remote' });
			} else if ((kind === 'git' || kind === 'url') && typeof src.url === 'string' && src.url.trim()) {
				const added = await addMarketplaceFromInput(src.url.trim());
				imported.push({ name: added.name, mode: 'remote' });
			} else if (kind === 'directory' && typeof src.path === 'string' && src.path.trim()) {
				const added = await addLocalDirectoryMarketplace(expandHomePath(src.path.trim()));
				imported.push({ name: added.name, mode: 'local' });
			} else {
				failed.push({ name: cliName, error: 'unsupported-source' });
			}
		} catch (err) {
			failed.push({ name: cliName, error: err instanceof Error ? err.message : String(err) });
		}
	}
	return { imported, failed };
}

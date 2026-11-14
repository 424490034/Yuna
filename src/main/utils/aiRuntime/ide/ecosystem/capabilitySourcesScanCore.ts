/**
 * 能力源扫描内核：规则/技能/命令/钩子/MCP 的只读采集，输出统一条目形状。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { McpServerStore } from '../../../nodeServer/store/ai/mcp';
import type { McpServerConfig } from '../../mcp/types';
import type {
	CapabilitySourceEntry,
	CapabilitySourceOverrides,
} from '../../../../../shared/ide/capabilitySources';
import type { SkillProviderOverrides } from '../../../../../shared/ide/skillProviders';
import { readWorkspaceHooksStatus } from '../hooks/hooksService';
import { discoverEcosystem } from './ecosystemDiscoveryService';

/** 单目录规则扫描上限（防止超大目录拖慢设置页） */
const RULE_SCAN_MAX_FILES = 400;

/** 兼容扫描目录定义 */
interface RuleSourceRoot {
	/** 来源标识 */
	source: 'user' | 'workspace' | 'legacy';
	/** 绝对目录 */
	root: string;
}

/** 递归收集 markdown 规则文件 */
async function collectRuleEntries(
	root: string,
	relPrefix: string,
	out: Array<{ relPath: string; absPath: string }>,
): Promise<void> {
	if (out.length >= RULE_SCAN_MAX_FILES) {
		return;
	}
	let entries: Array<{
		name: string;
		isDirectory: () => boolean;
		isFile: () => boolean;
	}>;
	try {
		entries = await fs.readdir(root, { withFileTypes: true });
	} catch {
		return;
	}
	for (const entry of entries) {
		if (out.length >= RULE_SCAN_MAX_FILES) {
			return;
		}
		const absPath = path.join(root, entry.name);
		if (entry.isDirectory()) {
			await collectRuleEntries(absPath, `${relPrefix}${entry.name}/`, out);
			continue;
		}
		if (entry.isFile() && /\.(md|mdc)$/i.test(entry.name)) {
			out.push({ relPath: `${relPrefix}${entry.name}`, absPath });
		}
	}
}

/** 构造规则来源目录 */
function buildRuleSourceRoots(workspaceRoot: string | null): RuleSourceRoot[] {
	const home = os.homedir();
	const roots: RuleSourceRoot[] = [
		{ source: 'user', root: path.join(home, '.yuna', 'rules') },
		{ source: 'legacy', root: path.join(home, '.claude', 'rules') },
		{ source: 'legacy', root: path.join(home, '.cursor', 'rules') },
	];
	if (workspaceRoot?.trim()) {
		const root = path.resolve(workspaceRoot);
		roots.push(
			{ source: 'workspace', root: path.join(root, '.yuna', 'rules') },
			{ source: 'legacy', root: path.join(root, '.claude', 'rules') },
			{ source: 'legacy', root: path.join(root, '.cursor', 'rules') },
		);
	}
	return roots;
}

/** 扫描规则条目 */
export async function collectRuleSources(
	workspaceRoot: string | null,
	errors: string[],
): Promise<CapabilitySourceEntry[]> {
	const out: CapabilitySourceEntry[] = [];
	for (const sourceRoot of buildRuleSourceRoots(workspaceRoot)) {
		const files: Array<{ relPath: string; absPath: string }> = [];
		try {
			await collectRuleEntries(sourceRoot.root, '', files);
		} catch (error) {
			errors.push(
				`规则扫描失败 ${sourceRoot.root}: ${error instanceof Error ? error.message : String(error)}`,
			);
			continue;
		}
		for (const file of files) {
			out.push({
				kind: 'rule',
				name: file.relPath,
				source: sourceRoot.source,
				path: file.absPath,
			});
		}
	}
	return out;
}

/** 映射生态扫描来源到能力源来源 */
function mapEcosystemSource(
	source: 'user' | 'project' | 'plugin' | 'builtin',
): CapabilitySourceEntry['source'] {
	if (source === 'project') {
		return 'workspace';
	}
	if (source === 'builtin') {
		return 'legacy';
	}
	return source;
}

/** 生态条目扫描入参 */
interface CollectEcosystemSourcesInput {
	/** 工作区根 */
	workspaceRoot: string | null;
	/** 错误收集器 */
	errors: string[];
	/** 技能 provider 启停覆盖 */
	providerOverrides?: SkillProviderOverrides;
	/** 能力源启停覆盖 */
	capabilityOverrides?: CapabilitySourceOverrides;
}

/** 扫描技能与命令条目 */
export async function collectEcosystemSources(
	input: CollectEcosystemSourcesInput,
): Promise<CapabilitySourceEntry[]> {
	const { workspaceRoot, errors } = input;
	try {
		const snapshot = await discoverEcosystem(workspaceRoot, {
			providerOverrides: input.providerOverrides,
			capabilityOverrides: input.capabilityOverrides,
		});
		errors.push(...snapshot.errors);
		const out: CapabilitySourceEntry[] = [];
		for (const item of snapshot.items) {
			if (item.kind !== 'skill' && item.kind !== 'command') {
				continue;
			}
			out.push({
				kind: item.kind,
				name: item.name,
				source: mapEcosystemSource(item.source),
				path: item.path,
				...(item.provider ? { provider: item.provider } : {}),
				...(item.description ? { description: item.description } : {}),
			});
		}
		return out;
	} catch (error) {
		errors.push(
			`生态扫描失败: ${error instanceof Error ? error.message : String(error)}`,
		);
		return [];
	}
}

/** 扫描工作区钩子条目 */
export async function collectHookSources(
	workspaceRoot: string | null,
	errors: string[],
): Promise<CapabilitySourceEntry[]> {
	try {
		const status = await readWorkspaceHooksStatus({ workspaceRoot, enabled: true });
		errors.push(...status.errors);
		return status.config.hooks.map((hook) => ({
			kind: 'hook' as const,
			name: `${hook.name} (${hook.kind})`,
			source: 'workspace' as const,
			...(status.configPath ? { path: status.configPath } : {}),
			description: hook.command,
		}));
	} catch (error) {
		errors.push(
			`钩子扫描失败: ${error instanceof Error ? error.message : String(error)}`,
		);
		return [];
	}
}

/** 映射 MCP 条目来源 */
function mapMcpSource(server: McpServerConfig): CapabilitySourceEntry['source'] {
	if (server.isBuiltin || server.source === 'builtin') {
		return 'legacy';
	}
	if (server.id.startsWith('plugin-mcp:') || server.source === 'market') {
		return 'plugin';
	}
	return 'user';
}

/** 扫描 MCP 条目 */
export async function collectMcpSources(
	errors: string[],
): Promise<CapabilitySourceEntry[]> {
	try {
		const servers = await McpServerStore.getAll();
		return servers.map((server) => ({
			kind: 'mcp' as const,
			name: server.name,
			source: mapMcpSource(server),
			path: server.id,
			...(server.command ? { description: server.command } : {}),
		}));
	} catch (error) {
		errors.push(
			`MCP 扫描失败: ${error instanceof Error ? error.message : String(error)}`,
		);
		return [];
	}
}

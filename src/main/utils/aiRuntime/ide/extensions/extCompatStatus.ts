/**
 * extCompatStatus — 扩展兼容状态计算（引擎 / proposed API / 宿主类型 / 失败原因）。
 *
 * 供设置/扩展面板如实呈现「为什么某个扩展装上了却用不了」：引擎不兼容、proposed API 未放行、
 * 无可用宿主、被熔断停用。数据源为注册表条目 + 扩展清单，计算为纯函数 + 一层清单读取。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { readRegistry } from './extRegistry';
import type { ExtRegistryEntry } from './extRegistry';
import { registryFileUnder } from './extInstallPaths';
import { isEngineCompatible } from './extVscodeSync';
import { HOST_VSCODE_ENGINE_VERSION } from './extEngineVersion.generated';
import { buildProposedApiGrants, type ProposedApiPolicy } from './extProposedApi';

/** 扩展宿主类型 */
export type ExtHostKind = 'local-process' | 'web-worker' | 'unavailable';

/** 清单兼容面（读取结果） */
export interface ExtManifestCompat {
	/** 清单声明的 engines.vscode（未声明为 null） */
	engine: string | null;
	/** 清单声明的 enabledApiProposals（缺失为空数组） */
	proposals: string[];
	/** 清单是否声明 main 入口 */
	hasMainEntry: boolean;
	/** 清单是否声明 browser 入口 */
	hasBrowserEntry: boolean;
}

/** 单个扩展的兼容状态（面板展示） */
export interface ExtCompatStatus {
	/** 扩展 id */
	id: string;
	/** 引擎范围是否被宿主支持 */
	engineCompatible: boolean;
	/** 清单声明的 engines.vscode（未声明为 null） */
	engine: string | null;
	/** 清单申请但未放行的提案（仅当策略未放行时非空） */
	proposedApisRequired: string[];
	/** 实际放行的提案 */
	proposedApisGranted: string[];
	/** 由入口点推断的宿主类型 */
	hostKind: ExtHostKind;
	/** 最近失败原因（熔断等；无则 null） */
	lastError: string | null;
	/** 注册表状态（installed/disabled/crashed） */
	status: string;
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 由入口点标记推断宿主类型（main 优先，其次 browser，都没有即无可用宿主） */
export function deriveHostKind(
	hasMainEntry: boolean | undefined,
	hasBrowserEntry: boolean | undefined
): ExtHostKind {
	if (hasMainEntry) {
		return 'local-process';
	}
	if (hasBrowserEntry) {
		return 'web-worker';
	}
	return 'unavailable';
}

/**
 * 构建单条兼容状态（纯函数）。
 *
 * `manifest` 为 null 表示清单读不到：引擎按兼容放行（不误报），提案按空申请，宿主按注册表入口点标记。
 */
export function buildCompatStatus(
	entry: ExtRegistryEntry,
	manifest: ExtManifestCompat | null,
	policy: ProposedApiPolicy,
	hostEngine: string
): ExtCompatStatus {
	const engine = manifest?.engine ?? null;
	const required = manifest?.proposals ?? [];
	const granted = buildProposedApiGrants([{ id: entry.id, proposals: required }], policy)[entry.id] ?? [];
	const hasMain = manifest?.hasMainEntry ?? entry.hasMainEntry;
	const hasBrowser = manifest?.hasBrowserEntry ?? entry.hasBrowserEntry;
	return {
		id: entry.id,
		engineCompatible: isEngineCompatible(engine, hostEngine),
		engine,
		proposedApisRequired: required,
		proposedApisGranted: granted,
		hostKind: deriveHostKind(hasMain, hasBrowser),
		lastError: entry.status === 'crashed' ? '激活失败或被熔断停用' : null,
		status: entry.status,
	};
}

/** 读取清单兼容面（缺失/损坏/类型不符逐字段回落） */
async function readManifestCompat(installPath: string): Promise<ExtManifestCompat | null> {
	try {
		const parsed: unknown = JSON.parse(await fsp.readFile(path.join(installPath, 'package.json'), 'utf-8'));
		if (!isRecord(parsed)) {
			return null;
		}
		const engines = isRecord(parsed.engines) ? parsed.engines : {};
		const engine = typeof engines.vscode === 'string' && engines.vscode.trim().length > 0 ? engines.vscode.trim() : null;
		const proposals = Array.isArray(parsed.enabledApiProposals)
			? parsed.enabledApiProposals.filter((name): name is string => typeof name === 'string')
			: [];
		return {
			engine,
			proposals,
			hasMainEntry: typeof parsed.main === 'string' && parsed.main.length > 0,
			hasBrowserEntry: typeof parsed.browser === 'string' && parsed.browser.length > 0,
		};
	} catch {
		return null;
	}
}

/** 计算全部已装扩展的兼容状态（按 id 升序，与注册表列出顺序一致） */
export async function computeCompatStatuses(
	userDataDir: string,
	policy: ProposedApiPolicy,
	hostEngine: string = HOST_VSCODE_ENGINE_VERSION
): Promise<ExtCompatStatus[]> {
	const state = await readRegistry(registryFileUnder(userDataDir));
	const entries = Object.values(state.extensions).sort((left, right) => left.id.localeCompare(right.id));
	const statuses: ExtCompatStatus[] = [];
	for (const entry of entries) {
		const manifest = await readManifestCompat(entry.installPath);
		statuses.push(buildCompatStatus(entry, manifest, policy, hostEngine));
	}
	return statuses;
}

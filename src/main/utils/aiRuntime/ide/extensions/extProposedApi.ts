/**
 * extProposedApi — 扩展 proposed API 放行策略与放行表构建。
 *
 * 宿主把已安装扩展清单里的 `enabledApiProposals` 视为申请；是否放行由策略决定。
 * 放行表以 `extensionEnabledApiProposals` 形态注入宿主 product 配置，
 * 使扩展声明的 API 提案在官方 proposed-api 门禁处通过（否则被静默剥离并报错）。
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { ExtRegistryEntry } from './extRegistry';

/** 放行策略：`off` 全部拒绝；`all` 放行扩展自行声明的提案 */
export type ProposedApiPolicy = 'off' | 'all';

/** 单个扩展的提案申请（清单来源） */
export interface ProposedApiRequest {
	/** 扩展 id（publisher.name） */
	id: string;
	/** 清单声明的 API 提案（缺失为空数组） */
	proposals: string[];
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 归一化策略值（未知/缺省按 off） */
export function normalizeProposedApiPolicy(raw: unknown): ProposedApiPolicy {
	return raw === 'all' ? 'all' : 'off';
}

/**
 * 构建宿主放行表（`extensionEnabledApiProposals` 形态）。
 *
 * - `off`：返回空表（官方门禁将剥离全部提案）；
 * - `all`：逐扩展放行其自行声明的提案（去重、去空，无有效提案的扩展不入表）。
 */
export function buildProposedApiGrants(
	requests: readonly ProposedApiRequest[],
	policy: ProposedApiPolicy
): Record<string, string[]> {
	if (policy !== 'all') {
		return {};
	}
	const grants: Record<string, string[]> = {};
	for (const request of requests) {
		const id = typeof request.id === 'string' ? request.id.trim() : '';
		if (!id) {
			continue;
		}
		const proposals = [
			...new Set(
				request.proposals.filter(
					(name): name is string => typeof name === 'string' && name.trim().length > 0
				)
			),
		];
		if (proposals.length > 0) {
			grants[id] = proposals;
		}
	}
	return grants;
}

/** 读取单个扩展清单声明的 `enabledApiProposals`（缺失/损坏/类型不符返回空数组） */
async function readDeclaredProposals(installPath: string): Promise<string[]> {
	try {
		const parsed: unknown = JSON.parse(await fsp.readFile(path.join(installPath, 'package.json'), 'utf-8'));
		if (!isRecord(parsed)) {
			return [];
		}
		const raw = parsed.enabledApiProposals;
		if (!Array.isArray(raw)) {
			return [];
		}
		return raw.filter((name): name is string => typeof name === 'string');
	} catch {
		return [];
	}
}

/**
 * 从注册表条目收集各扩展的提案申请（仅已启用者；清单读不到的按空申请）。
 *
 * 逐条独立读取：单个扩展清单损坏不影响其余条目。
 */
export async function collectProposedApiRequests(
	entries: readonly ExtRegistryEntry[]
): Promise<ProposedApiRequest[]> {
	const requests: ProposedApiRequest[] = [];
	for (const entry of entries) {
		if (!entry?.enabled || !entry.installPath) {
			continue;
		}
		requests.push({ id: entry.id, proposals: await readDeclaredProposals(entry.installPath) });
	}
	return requests;
}

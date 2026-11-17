/**
 * SettingsAccountPoolCard.model — 账户池编辑行模型与提交校验（纯函数，便于单测）。
 */
import type {
	AgentAccountPoolDefinitionSettings,
	AgentAccountPoolsSettings,
} from '../../types/agentSettingsTypes';
import {
	findAccountPoolMapping,
	isSafeAccountPoolKey,
	normalizeAccountPoolAgentName,
} from '../../../../../../../../shared/ide/accountPoolName';

/** 账户池编辑行 */
export interface PoolRow {
	/** 稳定行 key */
	key: string;
	/** 池 id（可编辑） */
	id: string;
	/** 展示名 */
	label: string;
	/** 池内账户 id */
	accounts: string[];
	/** 并发上限（文本，0=不限） */
	maxConcurrent: string;
	/** 每分钟上限（文本，0=不限） */
	maxPerMinute: string;
	/** 每会话上限（文本，0=不限） */
	maxPerSession: string;
}

/** 子代理映射行 */
export interface MappingRow {
	/** 稳定行 key */
	key: string;
	/** 子代理名 */
	name: string;
	/** 池 id 或 inherit */
	poolId: string;
}

/** 校验结论 */
export interface AccountPoolBuildResult {
	/** 是否通过 */
	ok: boolean;
	/** 首个错误（ok=false） */
	error?: string;
	/** 归一化设置（ok=true） */
	settings?: AgentAccountPoolsSettings;
}

/** 生成行 key */
export function newPoolRowKey(): string {
	return globalThis.crypto?.randomUUID?.() ?? `pool-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 生成映射行 key */
export function newMappingRowKey(): string {
	return globalThis.crypto?.randomUUID?.() ?? `map-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/** 数字文本转非负整数（空值=0；非法返回 null） */
export function parseLimitText(raw: string): number | null {
	const text = raw.trim();
	if (text === '') {
		return 0;
	}
	const value = Number(text);
	if (!Number.isFinite(value) || value < 0) {
		return null;
	}
	return Math.floor(value);
}

/** 从设置定义生成编辑行 */
export function rowFromDefinition(
	id: string,
	definition: AgentAccountPoolDefinitionSettings,
): PoolRow {
	return {
		key: newPoolRowKey(),
		id,
		label: definition.label ?? id,
		accounts: [...definition.accounts],
		maxConcurrent: String(definition.limits?.maxConcurrent ?? 0),
		maxPerMinute: String(definition.limits?.maxPerMinute ?? 0),
		maxPerSession: String(definition.limits?.maxPerSession ?? 0),
	};
}

/** 新建空账户池行 */
export function createEmptyPoolRow(): PoolRow {
	return {
		key: newPoolRowKey(),
		id: '',
		label: '',
		accounts: [],
		maxConcurrent: '0',
		maxPerMinute: '0',
		maxPerSession: '0',
	};
}

/** 从设置生成映射行（子代理定义名 ∪ 已配置映射名） */
export function buildMappingRows(
	subagentNames: readonly string[],
	subagentPools: Record<string, string> | undefined,
): MappingRow[] {
	// info 名称按归一键去重（保留首次出现的原值展示），映射查找同样走归一键
	const names = new Map<string, string>();
	for (const name of subagentNames) {
		const trimmed = name.trim();
		const key = normalizeAccountPoolAgentName(trimmed);
		if (trimmed && !names.has(key)) {
			names.set(key, trimmed);
		}
	}
	for (const name of Object.keys(subagentPools ?? {})) {
		const trimmed = name.trim();
		const key = normalizeAccountPoolAgentName(trimmed);
		if (trimmed && !names.has(key)) {
			names.set(key, trimmed);
		}
	}
	return [...names.values()].map((name) => ({
		key: newMappingRowKey(),
		name,
		poolId: findAccountPoolMapping(subagentPools, name) ?? 'inherit',
	}));
}

/** 校验并生成可落盘设置 */
export function buildAccountPoolsSettings(input: {
	/** 账户池行 */
	rows: readonly PoolRow[];
	/** 子代理映射行 */
	mappingRows: readonly MappingRow[];
	/** 缺省池 id */
	defaultPoolId: string;
	/** 已知账户集合（空集合跳过存在性校验） */
	knownAccountIds: ReadonlySet<string>;
}): AccountPoolBuildResult {
	// info 用 Map 暂存，避免 __proto__ 等键改写对象原型；提交时再安全转回普通记录
	const pools = new Map<string, AgentAccountPoolDefinitionSettings>();
	for (const row of input.rows) {
		const id = row.id.trim();
		if (!id) {
			return { ok: false, error: `账户池 id 不能为空` };
		}
		if (!isSafeAccountPoolKey(id)) {
			return { ok: false, error: `账户池 id 不允许使用保留键: ${id}` };
		}
		if (pools.has(id)) {
			return { ok: false, error: `账户池 id 重复: ${id}` };
		}
		const accounts = [...new Set(row.accounts.map((item) => item.trim()).filter((item) => item !== ''))];
		if (accounts.length === 0) {
			return { ok: false, error: `账户池 ${id} 至少选择一个账户` };
		}
		if (input.knownAccountIds.size > 0) {
			for (const accountId of accounts) {
				if (!input.knownAccountIds.has(accountId)) {
					return { ok: false, error: `账户池 ${id} 引用未知账户: ${accountId}` };
				}
			}
		}
		const maxConcurrent = parseLimitText(row.maxConcurrent);
		const maxPerMinute = parseLimitText(row.maxPerMinute);
		const maxPerSession = parseLimitText(row.maxPerSession);
		if (maxConcurrent === null || maxPerMinute === null || maxPerSession === null) {
			return { ok: false, error: `账户池 ${id} 上限必须为非负整数（0 表示不限）` };
		}
		pools.set(id, {
			id,
			label: row.label.trim() || id,
			accounts,
			limits: { maxConcurrent, maxPerMinute, maxPerSession },
		});
	}
	const defaultPoolId = input.defaultPoolId.trim();
	if (defaultPoolId && !pools.has(defaultPoolId)) {
		return { ok: false, error: `默认池引用未知账户池: ${defaultPoolId}` };
	}
	const subagentPools: Record<string, string> = {};
	const seenMappingNames = new Set<string>();
	for (const row of input.mappingRows) {
		const name = row.name.trim();
		const poolId = row.poolId.trim();
		if (!name) {
			return { ok: false, error: '子代理映射名不能为空' };
		}
		if (!isSafeAccountPoolKey(name)) {
			return { ok: false, error: `子代理映射名不允许使用保留键: ${name}` };
		}
		// info 写入侧按归一键去重，但保留用户输入原值用于展示
		const normalizedName = normalizeAccountPoolAgentName(name);
		if (seenMappingNames.has(normalizedName)) {
			return { ok: false, error: `子代理映射重复（忽略大小写/空格）: ${name}` };
		}
		seenMappingNames.add(normalizedName);
		if (poolId !== 'inherit' && !pools.has(poolId)) {
			return { ok: false, error: `子代理 ${name} 引用未知账户池: ${poolId || '(空)'}` };
		}
		subagentPools[name] = poolId;
	}
	return {
		ok: true,
		settings: {
			// info fromEntries 以数据属性写入，__proto__ 等键不会改写原型
			pools: Object.fromEntries(pools),
			...(defaultPoolId ? { defaultPoolId } : {}),
			subagentPools,
		},
	};
}

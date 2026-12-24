/**
 * agentRuntimeSettings — 智能体运行时设置域归一化（传输 / worker / 账户池）
 *
 * 只做宽松归一：非法值回退缺省，未配置保持缺省，避免旧配置漂移导致 UI 崩溃。
 */
import type {
	AgentAccountPoolDefinitionSettings,
	AgentAccountPoolLimitsSettings,
	AgentAccountPoolsSettings,
	AgentAnthropicMessageThreadsSettings,
	AgentPrewalkImplementationSettings,
	AgentResponsesWebSocketSettings,
	AgentSubagentWorkerSettings,
} from '../types/agentSettingsTypes';

/** 判定普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取非负整数（非法回退缺省） */
function readNonNegativeInt(value: unknown, fallback: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.max(0, Math.floor(value));
}

/** 读取钳制范围内的非负整数 */
function readClampedInt(value: unknown, fallback: number, min: number, max: number): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return fallback;
	}
	return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 读取去空白字符串 */
function readText(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

/** 归一 Responses WebSocket 传输设置 */
export function normalizeResponsesWebSocketSettings(
	raw: unknown,
): AgentResponsesWebSocketSettings {
	const record = isRecord(raw) ? raw : {};
	return {
		enabled: record.enabled === true,
		idleTimeoutMs: readClampedInt(record.idleTimeoutMs, 30000, 5000, 300000),
		fallbackEnabled: record.fallbackEnabled !== false,
		maxReconnect: readClampedInt(record.maxReconnect, 2, 0, 5),
	};
}

/** 归一 Anthropic message-threads 设置 */
export function normalizeAnthropicMessageThreadsSettings(
	raw: unknown,
): AgentAnthropicMessageThreadsSettings {
	const record = isRecord(raw) ? raw : {};
	return {
		enabled: record.enabled === true,
		rebuildOnInvalid: record.rebuildOnInvalid !== false,
	};
}

/** 归一 worker 线程子代理执行设置（maxWorkers=0 表示按系统资源自动） */
export function normalizeSubagentWorkerSettings(raw: unknown): AgentSubagentWorkerSettings {
	const record = isRecord(raw) ? raw : {};
	return {
		enabled: record.enabled === true,
		maxWorkers: readClampedInt(record.maxWorkers, 0, 0, 4),
		idleTimeoutMs: readClampedInt(record.idleTimeoutMs, 60000, 5000, 600000),
	};
}

/** 归一 prewalk 实现即交接设置 */
export function normalizePrewalkImplementationSettings(
	raw: unknown,
): AgentPrewalkImplementationSettings {
	const record = isRecord(raw) ? raw : {};
	return { enabled: record.enabled === true };
}

/** 归一账户池上限 */
function normalizePoolLimits(raw: unknown): AgentAccountPoolLimitsSettings {
	const record = isRecord(raw) ? raw : {};
	return {
		maxConcurrent: readNonNegativeInt(record.maxConcurrent, 0),
		maxPerMinute: readNonNegativeInt(record.maxPerMinute, 0),
		maxPerSession: readNonNegativeInt(record.maxPerSession, 0),
	};
}

/** 归一单个账户池定义（空 id / 空账户返回 null 供调用方剔除） */
function normalizePoolDefinition(
	id: string,
	raw: unknown,
): AgentAccountPoolDefinitionSettings | null {
	const poolId = id.trim();
	if (!poolId || !isRecord(raw)) {
		return null;
	}
	const accounts = Array.isArray(raw.accounts)
		? [...new Set(raw.accounts.map(readText).filter((item) => item !== ''))]
		: [];
	if (accounts.length === 0) {
		return null;
	}
	return {
		id: poolId,
		label: readText(raw.label) || poolId,
		accounts,
		limits: normalizePoolLimits(raw.limits),
	};
}

/** 归一账户池设置（未配置返回空池） */
export function normalizeAccountPoolsSettings(raw: unknown): AgentAccountPoolsSettings {
	const record = isRecord(raw) ? raw : {};
	// info 用 Map 暂存，避免 __proto__ 等键改写对象原型；返回时再安全转回普通记录
	const pools = new Map<string, AgentAccountPoolDefinitionSettings>();
	const rawPools = isRecord(record.pools) ? record.pools : {};
	for (const [poolId, value] of Object.entries(rawPools)) {
		const definition = normalizePoolDefinition(poolId, value);
		if (definition) {
			pools.set(definition.id, definition);
		}
	}
	const subagentPools: Record<string, string> = {};
	const rawSubagentPools = isRecord(record.subagentPools) ? record.subagentPools : {};
	for (const [agentName, poolIdRaw] of Object.entries(rawSubagentPools)) {
		const name = readText(agentName);
		const poolId = readText(poolIdRaw);
		if (name && poolId) {
			subagentPools[name] = poolId;
		}
	}
	const defaultPoolId = readText(record.defaultPoolId);
	return {
		// info fromEntries 以数据属性写入，__proto__ 等键不会改写原型
		pools: Object.fromEntries(pools),
		...(defaultPoolId && pools.has(defaultPoolId) ? { defaultPoolId } : {}),
		subagentPools,
	};
}

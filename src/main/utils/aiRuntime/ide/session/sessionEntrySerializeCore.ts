/**
 * 会话 entry 落盘序列化核心：单条/单字段失败隔离。
 *
 * 口径：
 * - 正常 entry 走原生 JSON.stringify（零行为漂移）；
 * - 序列化抛错（抛错 getter、循环引用）时降级为纯 JSON 投影后重试一次；
 * - 单字段读取失败只丢弃该字段，不影响同条其他字段与同批其他 entry。
 */

// info 序列化降级告警（按错误种类去重，避免每次追加刷屏）
import { describeErrorReason, warnEntrySerializeFailure } from './sessionPersistenceWarnCore';

/** 降级投影最大递归深度（防异常深链拖垮落盘热路径） */
const MAX_PROJECTION_DEPTH = 24;

/** 读取自有属性并安全投影（抛错字段跳过；循环引用丢弃；非有限数值归 null） */
export function sanitizeSessionEntry(
	value: unknown,
	depth = 0,
	seen = new WeakSet<object>(),
): unknown {
	if (value === null) {
		return null;
	}
	switch (typeof value) {
		case 'string':
		case 'boolean':
			return value;
		case 'number':
			return Number.isFinite(value) ? value : null;
		case 'bigint':
			return value.toString();
		case 'undefined':
		case 'function':
		case 'symbol':
			return undefined;
		case 'object':
			break;
		default:
			return undefined;
	}
	const objectValue = value as object;
	// info 循环引用直接丢弃（原生 stringify 同样无法表达环）
	if (seen.has(objectValue) || depth >= MAX_PROJECTION_DEPTH) {
		return undefined;
	}
	seen.add(objectValue);
	try {
		if (Array.isArray(objectValue)) {
			return sanitizeArray(objectValue, depth, seen);
		}
		return sanitizeRecord(objectValue, depth, seen);
	} finally {
		seen.delete(objectValue);
	}
}

/** 数组投影：逐项读取失败按 null 占位，保持下标语义 */
function sanitizeArray(
	value: readonly unknown[],
	depth: number,
	seen: WeakSet<object>,
): unknown[] {
	const out: unknown[] = [];
	for (let index = 0; index < value.length; index += 1) {
		let item: unknown;
		try {
			item = value[index];
		} catch {
			out.push(null);
			continue;
		}
		const safe = sanitizeSessionEntry(item, depth + 1, seen);
		out.push(safe === undefined ? null : safe);
	}
	return out;
}

/** 对象投影：toJSON 优先（日期/Buffer 等），失败或返回自身时回落自有可枚举字段 */
function sanitizeRecord(
	value: object,
	depth: number,
	seen: WeakSet<object>,
): Record<string, unknown> {
	let jsonValue: unknown;
	try {
		const toJSON = (value as { toJSON?: unknown }).toJSON;
		if (typeof toJSON === 'function') {
			jsonValue = (toJSON as () => unknown).call(value);
		}
	} catch {
		jsonValue = undefined;
	}
	// info toJSON 返回新值：按新值继续投影（返回自身时避免递归）
	if (jsonValue !== undefined && jsonValue !== value) {
		const projected = sanitizeSessionEntry(jsonValue, depth + 1, seen);
		return projected && typeof projected === 'object' && !Array.isArray(projected)
			? (projected as Record<string, unknown>)
			: {};
	}
	const out: Record<string, unknown> = {};
	let keys: readonly string[];
	try {
		keys = Object.keys(value);
	} catch {
		return out;
	}
	for (const key of keys) {
		let child: unknown;
		try {
			child = (value as Record<string, unknown>)[key];
		} catch {
			// info 抛错 getter：单字段丢弃，保留同条其余字段
			continue;
		}
		const safe = sanitizeSessionEntry(child, depth + 1, seen);
		if (safe !== undefined) {
			out[key] = safe;
		}
	}
	return out;
}

/**
 * 序列化单条会话 entry。
 * @param entry 待落盘 entry
 * @returns JSON 文本；无法降级出可序列化结构时返回 null（调用方跳过该条）
 */
export function stringifySessionEntry(entry: unknown): string | null {
	let serializeError: unknown;
	try {
		const text = JSON.stringify(entry);
		if (typeof text === 'string') {
			return text;
		}
		// info 原生序列化无结果（函数/符号等）：整条跳过并告警
		warnEntrySerializeFailure({ entry, reason: 'not-serializable', outcome: 'skipped' });
		return null;
	} catch (error) {
		// info 抛错 getter / 循环引用：降级纯 JSON 投影后重试一次
		serializeError = error;
	}
	const reason = describeErrorReason(serializeError);
	try {
		const safe = sanitizeSessionEntry(entry);
		if (safe === undefined) {
			// info 投影后仍无可落盘结构：整条跳过（字段级失败已在投影内丢弃）
			warnEntrySerializeFailure({ entry, reason, outcome: 'skipped' });
			return null;
		}
		const text = JSON.stringify(safe);
		if (typeof text === 'string') {
			// info 降级投影成功：保留 entry，仅丢弃不可序列化字段
			warnEntrySerializeFailure({ entry, reason, outcome: 'degraded' });
			return text;
		}
		warnEntrySerializeFailure({ entry, reason, outcome: 'skipped' });
		return null;
	} catch (error) {
		warnEntrySerializeFailure({ entry, reason: describeErrorReason(error), outcome: 'skipped' });
		return null;
	}
}

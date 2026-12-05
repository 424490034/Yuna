/** find 结果解析使用的通用读取助手。 */

/** 读取普通对象记录 */
export function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/** 读取数字或数字字符串（兼容货币前缀） */
export function readNumber(value: unknown): number | undefined {
	if (typeof value === 'number') {
		return Number.isFinite(value) ? value : undefined;
	}
	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (!trimmed) {
			return undefined;
		}
		const parsed = Number(trimmed.replace(/^\$/, ''));
		return Number.isFinite(parsed) ? parsed : undefined;
	}
	return undefined;
}

/** 读取对象或 JSON 字符串记录 */
export function asRecordOrJson(value: unknown): Record<string, unknown> | null {
	const direct = asRecord(value);
	if (direct) {
		return direct;
	}
	if (typeof value !== 'string') {
		return null;
	}
	const trimmed = value.trim();
	if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(trimmed);
		return asRecord(parsed);
	} catch {
		return null;
	}
}

/** 读取非空字符串 */
export function readString(value: unknown): string | undefined {
	if (typeof value !== 'string') {
		return undefined;
	}
	const trimmed = value.trim();
	return trimmed ? trimmed : undefined;
}

/** 在多个记录中读取首个数字字段 */
export function firstNumber(
	records: readonly Record<string, unknown>[],
	keys: readonly string[],
): number | undefined {
	for (const record of records) {
		for (const key of keys) {
			const parsed = readNumber(record[key]);
			if (parsed !== undefined) {
				return parsed;
			}
		}
	}
	return undefined;
}

/** 在多个记录中读取首个字符串字段 */
export function firstString(
	records: readonly Record<string, unknown>[],
	keys: readonly string[],
): string | undefined {
	for (const record of records) {
		for (const key of keys) {
			const parsed = readString(record[key]);
			if (parsed !== undefined) {
				return parsed;
			}
		}
	}
	return undefined;
}

/** 在多个记录中读取首个数组字段 */
export function firstArray(
	records: readonly Record<string, unknown>[],
	keys: readonly string[],
): unknown[] | undefined {
	for (const record of records) {
		for (const key of keys) {
			const value = record[key];
			if (Array.isArray(value)) {
				return value;
			}
		}
	}
	return undefined;
}

/** 展开根记录与常见嵌套容器 */
export function collectRecords(root: Record<string, unknown>): Record<string, unknown>[] {
	const records: Record<string, unknown>[] = [root];
	const seen = new Set<Record<string, unknown>>([root]);
	for (const key of ['find', 'details', 'metadata', 'meta', 'usage', 'stats'] as const) {
		const nested = asRecordOrJson(root[key]);
		if (nested && !seen.has(nested)) {
			seen.add(nested);
			records.push(nested);
		}
	}
	return records;
}

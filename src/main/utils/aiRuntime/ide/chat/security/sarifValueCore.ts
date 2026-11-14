/**
 * SARIF 值归一工具：把不可信输入收敛为可判定的基础值。
 */
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

/** 未知值收敛为普通对象 */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

/** 读取非空字符串 */
export function readString(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/** 读取有限数字 */
export function readNumber(value: unknown): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 读取数字或数字字符串（SARIF 安全分常为字符串） */
export function readScore(value: unknown): number | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return value;
	}
	if (typeof value === 'string' && value.trim().length > 0) {
		const parsed = Number(value);
		return Number.isFinite(parsed) ? parsed : undefined;
	}
	return undefined;
}

/** 读取字符串键值表（指纹表） */
export function readStringRecord(value: unknown): Record<string, string> {
	const record = asRecord(value);
	const result: Record<string, string> = {};
	if (!record) {
		return result;
	}
	for (const [key, item] of Object.entries(record)) {
		if (typeof item === 'string' && item.length > 0) {
			result[key] = item;
		}
	}
	return result;
}

/** 提取错误文本 */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 稳定哈希 */
export function hashOf(value: string): string {
	return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** 规范化产物 URI（文件 URL、反斜杠、仓库相对路径） */
export function normalizeArtifactUri(uri: string, repositoryRoot: string): string {
	let raw = uri;
	if (raw.startsWith('file:')) {
		try {
			raw = fileURLToPath(raw);
		} catch {
			raw = uri;
		}
	}
	raw = raw.replaceAll('\\', '/').replace(/^\.\//, '');
	const root = repositoryRoot.replaceAll('\\', '/').replace(/\/+$/, '');
	if (root && raw === root) {
		return '.';
	}
	if (root && raw.startsWith(`${root}/`)) {
		return raw.slice(root.length + 1);
	}
	return raw;
}

/** 规则标题：短描述优先，其次规则名 */
export function ruleTitle(rule: Record<string, unknown> | undefined): string | undefined {
	return readString(asRecord(rule?.shortDescription)?.text) ?? readString(rule?.name);
}

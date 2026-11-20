/**
 * Codex 发现映射：把单条 Codex 发现转为统一安全发现，含位置与指纹归一。
 *
 * 口径：
 * - 位置必须是仓库相对路径，越界/绝对路径不落入位置并记告警；
 * - 指纹优先使用供应商主指纹，缺失时按规则/分类/锚点/位置稳定散列；
 * - 等级优先读取 level，缺失时按分值阈值回落。
 */
import type { SecurityScanFinding, SecurityScanLevel } from '../ideSecurityScanStoreCore';
import { asRecord, hashOf, readNumber, readScore, readString } from './sarifValueCore';

/** 归一仓库相对路径；绝对路径或含越界段返回 undefined */
function readRelativeLocation(value: unknown): string | undefined {
	const raw = readString(value);
	if (!raw) {
		return undefined;
	}
	const normalized = raw.replaceAll('\\', '/').replace(/^\.\//, '');
	if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized)) {
		return undefined;
	}
	if (normalized.split('/').includes('..')) {
		return undefined;
	}
	return normalized;
}

/** 严重级归一：优先等级字符串，其次分值阈值 */
function resolveSeverity(value: Record<string, unknown> | undefined): SecurityScanLevel {
	const level = readString(value?.level);
	if (level === 'critical' || level === 'high' || level === 'medium' || level === 'low') {
		return level;
	}
	const score = readScore(value?.score);
	if (score !== undefined) {
		if (score >= 9) return 'critical';
		if (score >= 7) return 'high';
		if (score >= 4) return 'medium';
		if (score > 0) return 'low';
	}
	return 'info';
}

/** 位置列表归一，无效位置被丢弃 */
function resolveLocations(value: unknown, warnings: string[]): SecurityScanFinding['locations'] {
	const result: SecurityScanFinding['locations'] = [];
	if (!Array.isArray(value)) {
		return result;
	}
	for (const item of value) {
		const record = asRecord(item);
		const locationPath = readRelativeLocation(record?.path);
		const startLine = readNumber(record?.startLine);
		if (!locationPath) {
			warnings.push(`发现位置非法：${readString(record?.path) ?? '(空)'}`);
			continue;
		}
		if (startLine === undefined || startLine < 1) {
			warnings.push(`发现位置缺少有效起始行：${locationPath}`);
			continue;
		}
		const endLine = readNumber(record?.endLine);
		result.push({
			path: locationPath,
			startLine,
			...(endLine !== undefined && endLine >= startLine ? { endLine } : {}),
		});
	}
	return result;
}

/** 计算稳定指纹：供应商主指纹优先 */
function resolveFingerprint(input: {
	ruleId: string;
	category: string;
	anchor?: string;
	locations: SecurityScanFinding['locations'];
	primary?: string;
}): string {
	const anchor =
		input.primary ?? input.anchor ?? hashOf(`anchor|${input.ruleId}|${input.category}`);
	const locationKey = input.locations
		.map((location) => `${location.path}:${location.startLine ?? 0}:${location.endLine ?? 0}`)
		.join('|');
	return hashOf(`codex/v1|${input.ruleId}|${input.category}|${anchor}|${locationKey}`);
}

/**
 * 映射单条 Codex 发现。
 * @param source 原始发现对象
 * @param warnings 告警累加器
 * @returns 统一安全发现
 */
export function mapCodexFinding(
	source: Record<string, unknown>,
	warnings: string[],
): SecurityScanFinding {
	const ruleId = readString(source.ruleId) ?? 'codex-security.unknown';
	const taxonomy = asRecord(source.taxonomy);
	const category = readString(taxonomy?.category) ?? ruleId.split(/[./-]/)[0] ?? 'security';
	const locations = resolveLocations(source.locations, warnings);
	const primary = readString(asRecord(source.fingerprints)?.primary);
	const anchor = readString(asRecord(source.identity)?.anchor) ?? readString(source.findingId);
	const fingerprint = resolveFingerprint({ ruleId, category, anchor, locations, primary });
	const confidence = readString(asRecord(source.confidence)?.level);
	const disposition = readString(asRecord(source.validation)?.status);
	return {
		id: `codex-${fingerprint.slice(0, 16)}`,
		ruleId,
		title: readString(source.title) ?? ruleId,
		summary: readString(source.summary) ?? ruleId,
		severity: resolveSeverity(asRecord(source.severity)),
		...(confidence ? { confidence } : {}),
		...(disposition ? { disposition } : {}),
		fingerprint,
		locations: locations.length > 0 ? locations : [{ path: 'unknown', startLine: 1 }],
	};
}

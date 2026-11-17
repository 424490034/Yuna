/**
 * SARIF 文档解析：把 run / rule / result 规范化为统一安全发现。
 *
 * 缺字段容错：缺 ruleId 回退 sarif.unknown；缺消息回退规则描述；缺位置保留无位置发现。
 * 去重指纹优先采用产出方 fingerprints/partialFingerprints，否则按规则、分类、消息与位置派生。
 */
import type { SecurityScanFinding, SecurityScanLevel } from '../ideSecurityScanStoreCore';
import {
	asRecord,
	hashOf,
	normalizeArtifactUri,
	readNumber,
	readScore,
	readString,
	readStringRecord,
	ruleTitle,
} from './sarifValueCore';

/** 规则集合：按 id 索引 + 保留原序供 ruleIndex 回退 */
interface RunRuleSet {
	/** 按 id 索引 */
	byId: Map<string, Record<string, unknown>>;
	/** 原序规则 */
	list: Array<Record<string, unknown>>;
}

/** 单文档解析结果 */
export interface ParsedSarifDocument {
	/** 发现列表 */
	findings: SecurityScanFinding[];
	/** 产出方 */
	producer: { name: string; version?: string };
}

/** 收集单个 run 的规则 */
function collectRunRules(driver: Record<string, unknown> | undefined): RunRuleSet {
	const byId = new Map<string, Record<string, unknown>>();
	const list: Array<Record<string, unknown>> = [];
	const rawRules = Array.isArray(driver?.rules) ? driver.rules : [];
	for (const rawRule of rawRules) {
		const rule = asRecord(rawRule);
		if (!rule) {
			continue;
		}
		list.push(rule);
		const id = readString(rule.id);
		if (id) {
			byId.set(id, rule);
		}
	}
	return { byId, list };
}

/** 解析规则 id：ruleId 优先，其次 ruleIndex 回退 */
function resolveRuleId(result: Record<string, unknown>, rules: RunRuleSet): string {
	const direct = readString(result.ruleId);
	if (direct) {
		return direct;
	}
	const index = readNumber(result.ruleIndex);
	if (index !== undefined && index >= 0) {
		const id = readString(rules.list[index]?.id);
		if (id) {
			return id;
		}
	}
	return 'sarif.unknown';
}

/** 级别映射：安全分优先，其次 SARIF level */
function resolveSeverity(result: Record<string, unknown>, rule: Record<string, unknown> | undefined): SecurityScanLevel {
	const score =
		readScore(asRecord(result.properties)?.['security-severity']) ??
		readScore(asRecord(rule?.properties)?.['security-severity']);
	if (score !== undefined) {
		if (score >= 9) return 'critical';
		if (score >= 7) return 'high';
		if (score >= 4) return 'medium';
		if (score > 0) return 'low';
		return 'info';
	}
	switch (readString(result.level)) {
		case 'error':
			return 'high';
		case 'warning':
			return 'medium';
		case 'note':
			return 'low';
		default:
			return 'info';
	}
}

/** 规范化单个物理位置（缺路径或非法行号容忍） */
function normalizePhysicalLocation(
	physical: Record<string, unknown> | undefined,
	repositoryRoot: string,
): SecurityScanFinding['locations'][number] | null {
	const uri = readString(asRecord(physical?.artifactLocation)?.uri);
	if (!physical || !uri) {
		return null;
	}
	const region = asRecord(physical.region);
	const startLine = readNumber(region?.startLine);
	const endLine = readNumber(region?.endLine);
	return {
		path: normalizeArtifactUri(uri, repositoryRoot),
		...(startLine !== undefined && startLine >= 1 ? { startLine } : {}),
		...(endLine !== undefined && endLine >= 1 ? { endLine } : {}),
	};
}

/** 规范化结果位置列表（无法定位时返回空数组） */
function normalizeLocations(value: unknown, repositoryRoot: string): SecurityScanFinding['locations'] {
	const locations: SecurityScanFinding['locations'] = [];
	if (!Array.isArray(value)) {
		return locations;
	}
	for (const item of value) {
		const location = normalizePhysicalLocation(asRecord(asRecord(item)?.physicalLocation), repositoryRoot);
		if (location) {
			locations.push(location);
		}
	}
	return locations;
}

/** 选取产出方指纹（键排序后取首个非空值，保证稳定） */
function selectVendorFingerprint(result: Record<string, unknown>): string | undefined {
	const vendor = { ...readStringRecord(result.fingerprints), ...readStringRecord(result.partialFingerprints) };
	for (const key of Object.keys(vendor).sort()) {
		const value = vendor[key];
		if (value) {
			return value;
		}
	}
	return undefined;
}

/** 派生跨扫稳定指纹 */
function buildFingerprint(input: {
	ruleId: string;
	category: string;
	summary: string;
	locations: SecurityScanFinding['locations'];
	vendorFingerprint?: string;
}): string {
	const anchor = input.vendorFingerprint ?? hashOf(`anchor|${input.ruleId}|${input.category}|${input.summary}`);
	const locationKey = input.locations
		.map((location) => `${location.path}:${location.startLine ?? 0}:${location.endLine ?? 0}`)
		.join('|');
	return hashOf(`sarif/v1|${input.ruleId}|${input.category}|${anchor}|${locationKey}`);
}

/** 解析单条结果 */
function parseResult(input: {
	result: Record<string, unknown>;
	rules: RunRuleSet;
	repositoryRoot: string;
}): SecurityScanFinding {
	const ruleId = resolveRuleId(input.result, input.rules);
	const rule = input.rules.byId.get(ruleId);
	const properties = asRecord(input.result.properties);
	const message = asRecord(input.result.message);
	const title = ruleTitle(rule) ?? ruleId;
	const summary =
		readString(message?.text) ?? readString(message?.markdown) ?? readString(input.result.message) ?? title;
	const category = readString(properties?.category) ?? ruleId.split(/[./-]/)[0] ?? 'security';
	const locations = normalizeLocations(input.result.locations, input.repositoryRoot);
	const fingerprint = buildFingerprint({
		ruleId,
		category,
		summary,
		locations,
		vendorFingerprint: selectVendorFingerprint(input.result),
	});
	const confidence = readString(properties?.confidence);
	const disposition = readString(properties?.disposition);
	return {
		id: `sarif-${fingerprint.slice(0, 16)}`,
		ruleId,
		title,
		summary,
		severity: resolveSeverity(input.result, rule),
		...(confidence ? { confidence } : {}),
		...(disposition ? { disposition } : {}),
		fingerprint,
		locations,
	};
}

/**
 * 解析单个 SARIF 文档。
 * @param document 不可信文档
 * @param repositoryRoot 仓库根（位置归一）
 * @returns 解析结果；非 2.1.0 返回 null
 */
export function parseSarifDocument(document: unknown, repositoryRoot: string): ParsedSarifDocument | null {
	const doc = asRecord(document);
	if (!doc || readString(doc.version) !== '2.1.0' || !Array.isArray(doc.runs)) {
		return null;
	}
	const findings: SecurityScanFinding[] = [];
	let producer: ParsedSarifDocument['producer'] = { name: 'SARIF importer' };
	for (const rawRun of doc.runs) {
		const run = asRecord(rawRun);
		if (!run) {
			continue;
		}
		const driver = asRecord(asRecord(run.tool)?.driver);
		const name = readString(driver?.name);
		const version = readString(driver?.version);
		if (name && producer.name === 'SARIF importer') {
			producer = { name, ...(version ? { version } : {}) };
		}
		const rules = collectRunRules(driver);
		const results = Array.isArray(run.results) ? run.results : [];
		for (const rawResult of results) {
			const result = asRecord(rawResult);
			if (result) {
				findings.push(parseResult({ result, rules, repositoryRoot }));
			}
		}
	}
	return { findings, producer };
}

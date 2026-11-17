/**
 * Codex 安全包兼容导入：清单 / 发现 / 覆盖三文档合并为统一发现。
 *
 * 口径：
 * - 只接受 documentType + schemaVersion=1.0，三文档 scanId 必须一致；
 * - 位置必须是仓库相对路径，越界/绝对路径不落入位置并记告警；
 * - 指纹优先使用供应商主指纹，缺失时按规则/分类/锚点/位置稳定散列；
 * - 导入失败返回失败结果，不抛错。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { SecurityScanFinding, SecurityScanLevel } from '../ideSecurityScanStoreCore';
import type { SarifImportOutcome } from './sarifImportCore';
import { asRecord, errorMessage, hashOf, readNumber, readScore, readString } from './sarifValueCore';

/** 清单文档标识 */
const MANIFEST_DOCUMENT_TYPE = 'codex-security.scan-manifest';

/** 发现文档标识 */
const FINDINGS_DOCUMENT_TYPE = 'codex-security.findings';

/** 覆盖文档标识 */
const COVERAGE_DOCUMENT_TYPE = 'codex-security.coverage';

/** 支持的模式版本 */
const SUPPORTED_SCHEMA_VERSION = '1.0';

/** 三文档导入入参 */
export interface CodexBundleDocumentsInput {
	/** 清单文档 */
	manifest: unknown;
	/** 发现文档 */
	findings: unknown;
	/** 覆盖文档 */
	coverage: unknown;
	/** 仓库根，用于位置归一 */
	repositoryRoot: string;
	/** 可选报告正文 */
	report?: string;
	/** 可选 SARIF 附件 */
	sarif?: unknown;
}

/** 目录导入入参 */
export interface CodexBundleDirectoryInput {
	/** 安全包目录 */
	bundleDirectory: string;
	/** 仓库根 */
	repositoryRoot: string;
}

/** 构造失败结果 */
function failedOutcome(message: string): SarifImportOutcome {
	return {
		ok: false,
		findings: [],
		producer: { name: 'codex-security' },
		documentCount: 0,
		skippedDocumentCount: 0,
		duplicateCount: 0,
		errors: [message],
	};
}

/** 校验文档类型与版本 */
function isValidDocument(document: Record<string, unknown> | undefined, type: string): boolean {
	return document?.documentType === type && document.schemaVersion === SUPPORTED_SCHEMA_VERSION;
}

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
		input.primary ??
		input.anchor ??
		hashOf(`anchor|${input.ruleId}|${input.category}`);
	const locationKey = input.locations
		.map((location) => `${location.path}:${location.startLine ?? 0}:${location.endLine ?? 0}`)
		.join('|');
	return hashOf(`codex/v1|${input.ruleId}|${input.category}|${anchor}|${locationKey}`);
}

/** 映射单条发现 */
function mapFinding(source: Record<string, unknown>, warnings: string[]): SecurityScanFinding {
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

/**
 * 合并三文档为统一发现。
 * @param input 三文档与仓库根
 * @returns 统一导入结果
 */
export function importCodexBundleDocuments(input: CodexBundleDocumentsInput): SarifImportOutcome {
	const manifest = asRecord(input.manifest);
	const findingsDocument = asRecord(input.findings);
	const coverageDocument = asRecord(input.coverage);
	if (!isValidDocument(manifest, MANIFEST_DOCUMENT_TYPE)) {
		return failedOutcome('清单文档不是支持的 Codex 安全包版本');
	}
	if (!isValidDocument(findingsDocument, FINDINGS_DOCUMENT_TYPE)) {
		return failedOutcome('发现文档不是支持的 Codex 安全包版本');
	}
	if (!isValidDocument(coverageDocument, COVERAGE_DOCUMENT_TYPE)) {
		return failedOutcome('覆盖文档不是支持的 Codex 安全包版本');
	}
	const scan = asRecord(manifest?.scan);
	const scanId = readString(scan?.id);
	if (!scanId || readString(findingsDocument?.scanId) !== scanId || readString(coverageDocument?.scanId) !== scanId) {
		return failedOutcome('Codex 安全包三文档 scanId 不一致');
	}
	const producer = asRecord(scan?.producer);
	const warnings: string[] = [];
	const findings: SecurityScanFinding[] = [];
	const seen = new Set<string>();
	let duplicateCount = 0;
	const rawFindings = Array.isArray(findingsDocument?.findings) ? findingsDocument.findings : [];
	for (const raw of rawFindings) {
		const source = asRecord(raw);
		if (!source) {
			warnings.push('发现条目不是对象，已跳过');
			continue;
		}
		const finding = mapFinding(source, warnings);
		if (seen.has(finding.fingerprint)) {
			duplicateCount += 1;
			continue;
		}
		seen.add(finding.fingerprint);
		findings.push(finding);
	}
	return {
		ok: true,
		findings,
		producer: {
			name: readString(producer?.name) ?? 'codex-security',
			...(readString(producer?.version) ? { version: readString(producer?.version) as string } : {}),
		},
		documentCount: 1,
		skippedDocumentCount: 0,
		duplicateCount,
		errors: warnings,
		...(input.report !== undefined ? { report: input.report } : {}),
		...(input.sarif !== undefined ? { sarif: input.sarif } : {}),
	};
}

/** 读取 JSON 文件，失败抛出带路径的错误 */
async function readJsonFile(filePath: string): Promise<unknown> {
	return JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
}

/**
 * 从目录导入 Codex 安全包。
 * @param input 目录与仓库根
 * @returns 统一导入结果，读取失败返回失败结果
 */
export async function importCodexBundleFromDirectory(
	input: CodexBundleDirectoryInput,
): Promise<SarifImportOutcome> {
	const root = path.resolve(input.bundleDirectory);
	try {
		const manifest = await readJsonFile(path.join(root, 'scan-manifest.json'));
		const findings = await readJsonFile(path.join(root, 'findings.json'));
		const coverage = await readJsonFile(path.join(root, 'coverage.json'));
		const report = await fs.readFile(path.join(root, 'report.md'), 'utf8').catch(() => undefined);
		const sarifText = await fs.readFile(path.join(root, 'exports', 'results.sarif'), 'utf8').catch(() => undefined);
		return importCodexBundleDocuments({
			manifest,
			findings,
			coverage,
			repositoryRoot: input.repositoryRoot,
			...(report !== undefined ? { report } : {}),
			...(sarifText !== undefined ? { sarif: JSON.parse(sarifText) as unknown } : {}),
		});
	} catch (error) {
		return failedOutcome(`读取 Codex 安全包失败：${errorMessage(error)}`);
	}
}

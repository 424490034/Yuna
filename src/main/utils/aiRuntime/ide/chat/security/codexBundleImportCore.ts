/**
 * Codex 安全包兼容导入：清单 / 发现 / 覆盖三文档合并为统一发现。
 *
 * 口径：
 * - 只接受 documentType + schemaVersion=1.0，三文档 scanId 必须一致；
 * - 单条发现映射、位置与指纹归一由 codexFindingMapCore 负责；
 * - 导入失败返回失败结果，不抛错。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import type { SecurityScanFinding } from '../ideSecurityScanStoreCore';
import type { SarifImportOutcome } from './sarifImportCore';
import { mapCodexFinding } from './codexFindingMapCore';
import { asRecord, errorMessage, readString } from './sarifValueCore';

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
		const finding = mapCodexFinding(source, warnings);
		if (seen.has(finding.fingerprint)) {
			duplicateCount += 1;
			continue;
		}
		seen.add(finding.fingerprint);
		findings.push(finding);
	}
	const version = readString(producer?.version);
	return {
		ok: true,
		findings,
		producer: {
			name: readString(producer?.name) ?? 'codex-security',
			...(version ? { version } : {}),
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

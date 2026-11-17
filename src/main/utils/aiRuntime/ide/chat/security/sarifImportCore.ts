/**
 * SARIF 2.1.0 导入入口：多文档合并、指纹去重与损坏文件降级。
 *
 * 口径：
 * - 只接受 2.1.0；损坏文档跳过并记录错误，不阻断同批其他文档。
 * - 纯本地解析与读取，不发起任何网络请求。
 */
import * as fs from 'node:fs/promises';

import type { SecurityScanFinding } from '../ideSecurityScanStoreCore';
import { parseSarifDocument } from './sarifDocumentCore';
import { errorMessage } from './sarifValueCore';

/** 导入输入 */
export interface SarifImportInput {
	/** SARIF 文档列表 */
	documents: readonly unknown[];
	/** 仓库根（用于位置归一） */
	repositoryRoot: string;
	/** 与文档一一对应的来源路径（错误定位） */
	sourcePaths?: readonly string[];
}

/** 导入结果 */
export interface SarifImportOutcome {
	/** 是否至少有一个合法文档 */
	ok: boolean;
	/** 规范化发现 */
	findings: SecurityScanFinding[];
	/** 产出方 */
	producer: { name: string; version?: string };
	/** 合法文档数 */
	documentCount: number;
	/** 跳过文档数 */
	skippedDocumentCount: number;
	/** 去重条数 */
	duplicateCount: number;
	/** 错误明细 */
	errors: string[];
	/** 导入包携带的报告正文（可选） */
	report?: string;
	/** 导入包携带的 SARIF 附件（可选） */
	sarif?: unknown;
}

/** 构造失败结果 */
function failedOutcome(message: string): SarifImportOutcome {
	return {
		ok: false,
		findings: [],
		producer: { name: 'SARIF importer' },
		documentCount: 0,
		skippedDocumentCount: 0,
		duplicateCount: 0,
		errors: [message],
	};
}

/**
 * 合并导入多个 SARIF 文档（多文件/多 run）。
 * @param input 文档列表、仓库根与来源路径
 * @returns 规范化发现与错误明细
 */
export function importSarifDocuments(input: SarifImportInput): SarifImportOutcome {
	const findings: SecurityScanFinding[] = [];
	const seen = new Set<string>();
	const errors: string[] = [];
	let duplicateCount = 0;
	let documentCount = 0;
	let producer: SarifImportOutcome['producer'] = { name: 'SARIF importer' };
	for (const [index, document] of input.documents.entries()) {
		const parsed = parseSarifDocument(document, input.repositoryRoot);
		if (!parsed) {
			errors.push(`${input.sourcePaths?.[index] ?? `文档 #${index + 1}`} 不是合法的 SARIF 2.1.0 文档`);
			continue;
		}
		documentCount += 1;
		if (producer.name === 'SARIF importer' && parsed.producer.name !== 'SARIF importer') {
			producer = parsed.producer;
		}
		for (const finding of parsed.findings) {
			if (seen.has(finding.fingerprint)) {
				duplicateCount += 1;
				continue;
			}
			seen.add(finding.fingerprint);
			findings.push(finding);
		}
	}
	if (input.documents.length === 0) {
		errors.push('未提供 SARIF 文档');
	}
	return {
		ok: documentCount > 0,
		findings,
		producer,
		documentCount,
		skippedDocumentCount: input.documents.length - documentCount,
		duplicateCount,
		errors,
	};
}

/**
 * 从文本导入 SARIF（解析失败降级为失败结果）。
 * @param input 文本、仓库根与来源路径
 * @returns 规范化发现与错误明细
 */
export function importSarifText(input: {
	text: string;
	repositoryRoot: string;
	sourcePath?: string;
}): SarifImportOutcome {
	let document: unknown;
	try {
		document = JSON.parse(input.text) as unknown;
	} catch (error) {
		return failedOutcome(`${input.sourcePath ?? 'SARIF'} 解析失败：${errorMessage(error)}`);
	}
	return importSarifDocuments({
		documents: [document],
		repositoryRoot: input.repositoryRoot,
		...(input.sourcePath ? { sourcePaths: [input.sourcePath] } : {}),
	});
}

/**
 * 从单个文件导入 SARIF（读取或解析失败降级为失败结果）。
 * @param input 文件路径与仓库根
 * @returns 规范化发现与错误明细
 */
export async function importSarifFile(input: {
	filePath: string;
	repositoryRoot: string;
}): Promise<SarifImportOutcome> {
	try {
		const text = await fs.readFile(input.filePath, 'utf8');
		return importSarifText({ text, repositoryRoot: input.repositoryRoot, sourcePath: input.filePath });
	} catch (error) {
		return failedOutcome(`${input.filePath} 读取失败：${errorMessage(error)}`);
	}
}

/**
 * 从多个文件合并导入 SARIF（坏文件跳过，好文件继续合并）。
 * @param input 文件路径列表与仓库根
 * @returns 合并后的发现与错误明细
 */
export async function importSarifFiles(input: {
	filePaths: readonly string[];
	repositoryRoot: string;
}): Promise<SarifImportOutcome> {
	const documents: unknown[] = [];
	const sourcePaths: string[] = [];
	const errors: string[] = [];
	for (const filePath of input.filePaths) {
		try {
			documents.push(JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown);
			sourcePaths.push(filePath);
		} catch (error) {
			errors.push(`${filePath} 读取或解析失败：${errorMessage(error)}`);
		}
	}
	const merged = importSarifDocuments({ documents, repositoryRoot: input.repositoryRoot, sourcePaths });
	return {
		...merged,
		skippedDocumentCount: merged.skippedDocumentCount + errors.length,
		errors: [...errors, ...merged.errors],
		ok: merged.ok || merged.findings.length > 0,
	};
}

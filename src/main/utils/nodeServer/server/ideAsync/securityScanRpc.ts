/**
 * securityScanRpc — 安全扫描生产入口：SARIF 导入 / 跨扫比较 / 保留扫描列举。
 *
 * 口径：
 * - 工作区根由调用窗口注册表解析；显式 workspaceRoot 必须与已登记根一致；
 * - 导入文件须落在工作区或显式受控目录内，单文件与单批数量均有上限；
 * - 解析失败、路径越界与写入失败均返回可读错误，不向 RPC 抛出。
 */

import * as path from 'node:path';

import type { LogicFuncProps } from '../../router';
import { importSarifDocuments, type SarifImportOutcome } from '../../../aiRuntime/ide/chat/security/sarifImportCore';
import { storeImportedSarif } from '../../../aiRuntime/ide/chat/security/importedScanStoreCore';
import { importCodexBundleFromDirectory } from '../../../aiRuntime/ide/chat/security/codexBundleImportCore';
import {
	buildAllowedRoots,
	readSarifFileGuarded,
	resolveGuardedEntry,
	SARIF_MAX_FILE_COUNT,
} from './securityScanPathGuard';
import { compareSecurityScans, listSecurityScansWithStats } from './securityScanOperationsCore';
import type {
	SecurityScanCompareReq,
	SecurityScanCompareResp,
	SecurityScanImportReq,
	SecurityScanImportResp,
	SecurityScanListReq,
	SecurityScanListResp,
} from './securityScanTypes';
import { readIdeRootForWindow } from './workspaceWindowRoots';

/** 导入路由 props */
type ImportProps = LogicFuncProps<SecurityScanImportReq, SecurityScanImportResp>;

/** 比较路由 props */
type CompareProps = LogicFuncProps<SecurityScanCompareReq, SecurityScanCompareResp>;

/** 列举路由 props */
type ListProps = LogicFuncProps<SecurityScanListReq, SecurityScanListResp>;

/** 作用域解析结果 */
type ResolvedScope =
	| { ok: true; workspaceRoot: string; allowedRoots: string[] }
	| { ok: false; error: string };

/** 提取错误文本 */
function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** 读取请求体对象 */
function readBody(props: { requestBody?: { body?: unknown } }): Record<string, unknown> {
	return (props?.requestBody?.body ?? {}) as Record<string, unknown>;
}

/** 读取可选字符串 */
function readOptionalString(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** 读取字符串数组（丢弃非字符串与空串） */
function readStringArray(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '').map((item) => item.trim())
		: [];
}

/** 规范化路径比较键 */
function samePath(left: string, right: string): boolean {
	const norm = (value: string): string => {
		const resolved = path.resolve(value);
		return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
	};
	return norm(left) === norm(right);
}

/**
 * 解析调用方工作区根与受控目录。
 * @param body 请求体
 * @returns 作用域或可读错误
 */
function resolveScope(body: Record<string, unknown>): ResolvedScope {
	const yunaWinId = readOptionalString(body.yunaWinId) ?? '';
	const requestRoot = readOptionalString(body.workspaceRoot);
	const registeredRoot = readIdeRootForWindow(yunaWinId || undefined);
	let workspaceRoot: string;
	if (requestRoot) {
		if (!path.isAbsolute(requestRoot)) {
			return { ok: false, error: 'workspaceRoot 必须是绝对路径' };
		}
		if (registeredRoot && !samePath(registeredRoot, requestRoot)) {
			return { ok: false, error: 'workspaceRoot 与调用方已登记工作区不一致' };
		}
		workspaceRoot = path.resolve(registeredRoot ?? requestRoot);
	} else if (registeredRoot) {
		workspaceRoot = path.resolve(registeredRoot);
	} else {
		return { ok: false, error: '调用方未挂载工作区，无法限定扫描路径' };
	}
	const built = buildAllowedRoots({
		workspaceRoot,
		extraRoots: readStringArray(body.allowedRoots),
	});
	if (!built.ok) {
		return built;
	}
	return { ok: true, workspaceRoot, allowedRoots: built.roots };
}

/** 扫描导入输入（文件或目录） */
interface ScanImportInputs {
	/** 用户提供的路径列表 */
	filePaths: readonly string[];
	/** 工作区根 */
	workspaceRoot: string;
	/** 受控根列表 */
	allowedRoots: readonly string[];
	/** 读取/解析告警累加器 */
	warnings: string[];
}

/**
 * 统一导入入口：单目录按 Codex 安全包读取，其余按 SARIF 文档合并。
 * @param input 路径、作用域与告警累加器
 * @returns 导入结果；无合法输入返回 null
 */
async function importScanInputs(input: ScanImportInputs): Promise<SarifImportOutcome | null> {
	const singlePath = input.filePaths.length === 1 ? input.filePaths[0] : undefined;
	if (singlePath) {
		const probed = await resolveGuardedEntry({
			filePath: singlePath,
			workspaceRoot: input.workspaceRoot,
			allowedRoots: input.allowedRoots,
		});
		if (probed.ok && probed.isDirectory) {
			return importCodexBundleFromDirectory({
				bundleDirectory: probed.filePath,
				repositoryRoot: input.workspaceRoot,
			});
		}
	}
	const documents: unknown[] = [];
	const sourcePaths: string[] = [];
	for (const filePath of input.filePaths) {
		const read = await readSarifFileGuarded({
			filePath,
			workspaceRoot: input.workspaceRoot,
			allowedRoots: input.allowedRoots,
		});
		if (!read.ok) {
			input.warnings.push(`${read.filePath}：${read.error}`);
			continue;
		}
		try {
			documents.push(JSON.parse(read.text) as unknown);
			sourcePaths.push(read.filePath);
		} catch (error) {
			input.warnings.push(`${read.filePath} 解析失败：${errorMessage(error)}`);
		}
	}
	if (documents.length === 0) {
		return null;
	}
	return importSarifDocuments({
		documents,
		repositoryRoot: input.workspaceRoot,
		sourcePaths,
	});
}

/**
 * 导入一次或多份 SARIF 文件或 Codex 安全包目录。
 * @param props 路由 props
 * @returns 导入结果或可读错误
 */
export async function handleSecurityScanImport(props: ImportProps): Promise<SecurityScanImportResp> {
	const body = readBody(props);
	const scope = resolveScope(body);
	if (!scope.ok) {
		return { ok: false, error: scope.error };
	}
	const filePaths = readStringArray(body.filePaths);
	if (filePaths.length === 0) {
		return { ok: false, error: 'filePaths 不能为空' };
	}
	if (filePaths.length > SARIF_MAX_FILE_COUNT) {
		return { ok: false, error: `单批最多 ${SARIF_MAX_FILE_COUNT} 个文件` };
	}
	const warnings: string[] = [];
	const outcome = await importScanInputs({
		filePaths,
		workspaceRoot: scope.workspaceRoot,
		allowedRoots: scope.allowedRoots,
		warnings,
	});
	if (!outcome) {
		return { ok: false, error: '没有可导入的合法 SARIF 文档或 Codex 安全包', warnings };
	}
	const scanId = readOptionalString(body.scanId);
	const createdAt = readOptionalString(body.createdAt);
	const maxScans =
		typeof body.maxScans === 'number' && Number.isFinite(body.maxScans) && body.maxScans > 0
			? Math.floor(body.maxScans)
			: undefined;
	const stored = await storeImportedSarif({
		repositoryRoot: scope.workspaceRoot,
		outcome,
		...(scanId ? { scanId } : {}),
		...(createdAt ? { createdAt } : {}),
		...(maxScans !== undefined ? { maxScans } : {}),
	});
	const mergedWarnings = [...warnings, ...stored.warnings, ...outcome.errors];
	if (!stored.ok) {
		return {
			ok: false,
			error: stored.error ?? '导入扫描写入失败',
			warnings: mergedWarnings,
			errors: outcome.errors,
		};
	}
	return {
		ok: true,
		scanId: stored.scanId,
		findingCount: stored.findingCount,
		documentCount: outcome.documentCount,
		skippedDocumentCount: outcome.skippedDocumentCount + warnings.length,
		duplicateCount: outcome.duplicateCount,
		removedScanIds: stored.removedScanIds,
		warnings: mergedWarnings,
		errors: outcome.errors,
	};
}

/**
 * 比较最近两次（或指定两次）扫描。
 * @param props 路由 props
 * @returns 比较结果或可读错误
 */
export async function handleSecurityScanCompare(props: CompareProps): Promise<SecurityScanCompareResp> {
	const body = readBody(props);
	const scope = resolveScope(body);
	if (!scope.ok) {
		return { ok: false, error: scope.error };
	}
	const beforeScanId = readOptionalString(body.beforeScanId);
	const afterScanId = readOptionalString(body.afterScanId);
	return compareSecurityScans({
		repositoryRoot: scope.workspaceRoot,
		...(beforeScanId ? { beforeScanId } : {}),
		...(afterScanId ? { afterScanId } : {}),
	});
}

/**
 * 列举保留扫描与统计。
 * @param props 路由 props
 * @returns 扫描列表与统计或可读错误
 */
export async function handleSecurityScanList(props: ListProps): Promise<SecurityScanListResp> {
	const body = readBody(props);
	const scope = resolveScope(body);
	if (!scope.ok) {
		return { ok: false, error: scope.error };
	}
	return listSecurityScansWithStats({ repositoryRoot: scope.workspaceRoot });
}

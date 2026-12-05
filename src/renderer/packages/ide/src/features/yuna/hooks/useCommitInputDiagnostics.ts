/**
 * 提交信息诊断：提交前对输入内容与变更规模做校验，
 * 产出 error（阻断提交）与 warning（仅提示）两级诊断，与编辑器诊断分级一致。
 */
import { useMemo } from 'react';
import type { TFunction } from '../i18n';

/** 单行提交信息最大字符数（超长行在部分 hook 与评审系统会被截断） */
export const COMMIT_LINE_MAX_LENGTH = 72;

/** 触发大仓库警告的变更文件数阈值 */
export const COMMIT_LARGE_REPO_FILES = 5000;

/** 单条诊断 */
export interface CommitDiagnostic {
	/** 诊断级别：error 阻断提交，warning 仅提示 */
	severity: 'error' | 'warning';
	/** 已本地化的提示文案 */
	message: string;
}

/** 后端返回的提交信息校验摘要 */
export interface BackendCommitValidation {
	/** 阻断级错误 */
	errors: string[];
	/** 提示级告警 */
	warnings: string[];
}

/** 提交信息诊断结果 */
export interface CommitDiagnosticsResult {
	/** 全部诊断（按 error 优先） */
	diagnostics: CommitDiagnostic[];
	/** 是否存在阻断级诊断（有则禁用提交按钮） */
	blocked: boolean;
}

/** 诊断级别排序权重（error 在前） */
function severityRank(severity: CommitDiagnostic['severity']): number {
	return severity === 'error' ? 0 : 1;
}

/**
 * 校验提交信息：
 * - 超长行（error，定位到首行超长行号）
 * - 变更文件数超阈值（warning，提示提交可能较慢）
 * - 后端提交信息校验摘要（errors 阻断，warnings 提示）
 *
 * 空消息不校验：留空时提交链会自动生成信息（修补上次提交时则沿用原信息），
 * 与输入框 placeholder 的承诺一致，因此不产生阻断级诊断。
 */
export function validateCommitInput(
	message: string,
	changedFileCount: number,
	t: TFunction,
	backend?: BackendCommitValidation,
): CommitDiagnosticsResult {
	const diagnostics: CommitDiagnostic[] = [];
	const trimmed = message.trim();

	if (trimmed.length > 0) {
		const lines = trimmed.split('\n');
		const longLineIndex = lines.findIndex((line) => line.length > COMMIT_LINE_MAX_LENGTH);
		if (longLineIndex >= 0) {
			diagnostics.push({
				severity: 'error',
				message: t('scm.diagLineTooLong', { line: longLineIndex + 1, max: COMMIT_LINE_MAX_LENGTH }),
			});
		}
	}
	if (changedFileCount > COMMIT_LARGE_REPO_FILES) {
		diagnostics.push({
			severity: 'warning',
			message: t('scm.diagLargeRepo', { count: changedFileCount }),
		});
	}
	if (backend) {
		for (const text of backend.errors) {
			diagnostics.push({ severity: 'error', message: text });
		}
		for (const text of backend.warnings) {
			diagnostics.push({ severity: 'warning', message: text });
		}
	}
	const seen = new Set<string>();
	const deduped = diagnostics.filter((item) => {
		if (seen.has(item.message)) {
			return false;
		}
		seen.add(item.message);
		return true;
	});
	deduped.sort((left, right) => severityRank(left.severity) - severityRank(right.severity));
	return { diagnostics: deduped, blocked: deduped.some((item) => item.severity === 'error') };
}

/** 提交信息诊断 hook：随输入、变更规模与后端校验摘要实时计算 */
export function useCommitInputDiagnostics(
	message: string,
	changedFileCount: number,
	t: TFunction,
	backend?: BackendCommitValidation,
): CommitDiagnosticsResult {
	return useMemo(
		() => validateCommitInput(message, changedFileCount, t, backend),
		[message, changedFileCount, t, backend],
	);
}

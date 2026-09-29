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

/** 提交信息诊断结果 */
export interface CommitDiagnosticsResult {
	/** 全部诊断（按 error 优先） */
	diagnostics: CommitDiagnostic[];
	/** 是否存在阻断级诊断（有则禁用提交按钮） */
	blocked: boolean;
}

/**
 * 校验提交信息：
 * - 空消息（error）
 * - 超长行（error，定位到首行超长行号）
 * - 变更文件数超阈值（warning，提示提交可能较慢）
 */
export function validateCommitInput(
	message: string,
	changedFileCount: number,
	t: TFunction,
	options?: { amend?: boolean }
): CommitDiagnosticsResult {
	const diagnostics: CommitDiagnostic[] = [];
	const trimmed = message.trim();
	const amend = options?.amend === true;

	// info 修补上次提交允许消息留空（沿用原提交信息），此处仅对普通提交判空
	if (!amend && trimmed.length === 0) {
		diagnostics.push({ severity: 'error', message: t('scm.diagEmptyMessage') });
	} else if (trimmed.length > 0) {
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
	return { diagnostics, blocked: diagnostics.some((d) => d.severity === 'error') };
}

/** 提交信息诊断 hook：随输入与变更规模实时计算 */
export function useCommitInputDiagnostics(
	message: string,
	changedFileCount: number,
	t: TFunction,
	options?: { amend?: boolean }
): CommitDiagnosticsResult {
	// info 仅取 amend 布尔值入依赖：options 对象每次渲染新建，直接入依赖会退化为每次重算
	const amend = options?.amend === true;
	return useMemo(
		() => validateCommitInput(message, changedFileCount, t, { amend }),
		[message, changedFileCount, t, amend]
	);
}

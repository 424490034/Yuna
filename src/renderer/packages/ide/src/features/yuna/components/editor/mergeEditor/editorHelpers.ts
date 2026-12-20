import * as monaco from 'monaco-editor';
import { languageForPath as dshLanguageForPath } from '@deepseek-ai/dsh-util-code-language';

/** 单栏模型唯一 URI（合并过程内唯一，避免与任何 tab 共享模型） */
export function makeMergeUri(role: string, relPath: string): monaco.Uri {
	return monaco.Uri.parse(`git-merge:///${role}/${relPath}`);
}

/** 冲突标记占位计数（用于提示残留未清理的冲突块） */
export function countMergeMarkers(text: string): number {
	return (text.match(/^(<{7}|={7}|>{7})/gm) ?? []).length;
}

/** 按扩展名推断 Monaco 语言 */
export function languageForPath(relPath: string): string {
	const lower = relPath.toLowerCase();
	const shared = dshLanguageForPath(relPath);
	if (lower.endsWith('.tsx')) {
		return 'typescriptreact';
	}
	if (shared === 'typescript') return 'typescript';
	if (shared === 'javascript') return 'javascript';
	if (shared === 'json') return 'json';
	return 'plaintext';
}

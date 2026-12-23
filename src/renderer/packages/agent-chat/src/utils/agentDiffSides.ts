/**
 * unified diff 反解工具：把单文件 unified diff 拆成 original / modified 全文对。
 *
 * 背景：ai-changes 面板的 diff 段使用 Monaco DiffEditor 渲染（原生支持双栏/单栏/
 * 忽略空白字符/自动换行），需要 original + modified 文本对；git 侧只有 unified diff，
 * 这里按 hunk 行前缀（空格上下文 / - 旧 / + 新）重建两侧全文。
 */

import { classifyUnifiedDiffLines } from './unifiedDiffLines';

export type AgentDiffSides = {
	original: string;
	modified: string;
};

/** 解析失败的兜底结果：单侧为空，渲染层据此降级为纯文本展示 */
export const EMPTY_AGENT_DIFF_SIDES: AgentDiffSides = { original: '', modified: '' };

/**
 * 从 unified diff 文本重建 original / modified。
 * 仅取第一个文件的 patch（git:diffPreview 按单文件返回）；
 * 行归属由 hunk 感知分类给出：hunk 内以 `---`/`+++` 开头的内容行（SQL 注释、
 * Markdown 分隔线等）按删除/新增归侧，不会被误当作文件头丢弃；
 * 非 unified 格式或无 hunk 时返回空对。
 * @param diffText 单文件 unified diff 文本
 * @returns 两侧全文对
 */
export function splitUnifiedDiffToSides(diffText: string): AgentDiffSides {
	const lines = diffText.split('\n');
	const kinds = classifyUnifiedDiffLines(lines);
	const firstHunkIndex = kinds.indexOf('hunk');
	if (firstHunkIndex === -1) {
		return EMPTY_AGENT_DIFF_SIDES;
	}
	const originalLines: string[] = [];
	const modifiedLines: string[] = [];
	for (let i = firstHunkIndex + 1; i < lines.length; i++) {
		const kind = kinds[i];
		const line = lines[i] ?? '';
		// 后续 hunk 头与元信息行不参与重建；hunk 内容行按种类归侧
		if (kind === 'hunk' || kind === 'meta' || kind === 'skip') {
			continue;
		}
		if (kind === 'add') {
			modifiedLines.push(line.slice(1));
			continue;
		}
		if (kind === 'del') {
			originalLines.push(line.slice(1));
			continue;
		}
		// 上下文行（含空串行；unified 中上下文以单个空格前缀，部分工具产出会省略前缀）
		const contextText = line.startsWith(' ') ? line.slice(1) : line;
		originalLines.push(contextText);
		modifiedLines.push(contextText);
	}
	if (originalLines.length === 0 && modifiedLines.length === 0) {
		return EMPTY_AGENT_DIFF_SIDES;
	}
	return {
		original: originalLines.join('\n'),
		modified: modifiedLines.join('\n'),
	};
}

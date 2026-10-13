/**
 * unified diff 反解工具：把单文件 unified diff 拆成 original / modified 全文对。
 *
 * 背景：ai-changes 面板的 diff 段使用 Monaco DiffEditor 渲染（原生支持双栏/单栏/
 * 忽略空白字符/自动换行），需要 original + modified 文本对；git 侧只有 unified diff，
 * 这里按 hunk 行前缀（空格上下文 / - 旧 / + 新）重建两侧全文。
 */

export type AgentDiffSides = {
	original: string;
	modified: string;
};

/** 解析失败的兜底结果：单侧为空，渲染层据此降级为纯文本展示 */
export const EMPTY_AGENT_DIFF_SIDES: AgentDiffSides = { original: '', modified: '' };

/**
 * 从 unified diff 文本重建 original / modified。
 * 仅取第一个文件的 patch（git:diffPreview 按单文件返回）；
 * 非 unified 格式或无 hunk 时返回空对。
 */
export function splitUnifiedDiffToSides(diffText: string): AgentDiffSides {
	const lines = diffText.split('\n');
	const originalLines: string[] = [];
	const modifiedLines: string[] = [];
	let sawHunkHeader = false;
	let sawFileContent = false;

	for (const line of lines) {
		if (line.startsWith('diff --git ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
			continue;
		}
		if (line.startsWith('@@')) {
			sawHunkHeader = true;
			sawFileContent = true;
			continue;
		}
		if (!sawHunkHeader) {
			continue;
		}
		// info "\ No newline at end of file" 标记不影响行内容重建
		if (line.startsWith('\\')) {
			continue;
		}
		if (line.startsWith('+')) {
			modifiedLines.push(line.slice(1));
			continue;
		}
		if (line.startsWith('-')) {
			originalLines.push(line.slice(1));
			continue;
		}
		// 上下文行（含空串行；unified 中上下文以单个空格前缀，部分工具产出会省略前缀）
		const contextText = line.startsWith(' ') ? line.slice(1) : line;
		originalLines.push(contextText);
		modifiedLines.push(contextText);
	}

	if (!sawFileContent) {
		return EMPTY_AGENT_DIFF_SIDES;
	}
	return {
		original: originalLines.join('\n'),
		modified: modifiedLines.join('\n'),
	};
}

/**
 * promptDetection：提示符识别。
 * 无 shell integration 时需从缓冲区文本识别提示符边界，
 * 用于合成命令起始位置（命令行列）。识别结果为尽力而为的猜测。
 */

/** 提示符识别结果 */
export interface PromptMatch {
	/** 提示符文本（命令起始列即为其长度） */
	prompt: string;
	/** 是否为单行提示符（右提示符区域判定用） */
	likelySingleLine?: boolean;
}

/** 提示符以结束符结尾但缓冲区未渲染尾随空格时补一个空格 */
function adjustPrompt(prompt: string | undefined, lineText: string, char: string): string | undefined {
	if (!prompt) {
		return undefined;
	}
	if (lineText === prompt && prompt.endsWith(char)) {
		return `${prompt} `;
	}
	return prompt;
}

/**
 * 从一行文本识别提示符；识别不到返回 undefined。
 * 覆盖 PowerShell / 自定义（结束于 \u276f）/ bash / Python / 动态结束符 / cmd。
 */
export function detectPrompt(lineText: string, promptTerminator: string | undefined): PromptMatch | undefined {
	if (!lineText) {
		return undefined;
	}

	// info PowerShell
	const pwshMatch = lineText.match(/(?<prompt>(\(.+\)\s)?(?:PS.+>\s?))/);
	if (pwshMatch?.groups?.prompt) {
		const adjusted = adjustPrompt(pwshMatch.groups.prompt, lineText, '>');
		if (adjusted) {
			return { prompt: adjusted, likelySingleLine: true };
		}
	}

	// info 自定义提示符（starship 等以 \u276f 结尾）
	const customPrompt = lineText.match(/.*\u276f(?=[^\u276f]*$)/g)?.[0];
	if (customPrompt) {
		const adjusted = adjustPrompt(customPrompt, lineText, '\u276f');
		if (adjusted) {
			return { prompt: adjusted };
		}
	}

	// info bash
	const bashPrompt = lineText.match(/^(?<prompt>\$)/)?.groups?.prompt;
	if (bashPrompt) {
		const adjusted = adjustPrompt(bashPrompt, lineText, '$');
		if (adjusted) {
			return { prompt: adjusted };
		}
	}

	// info Python（命名分组不可与 g 标志共用，否则 groups 不可读；组名后的 “>” 计入内容）
	const pythonPrompt = lineText.match(/^(?<prompt>>>> )/)?.groups?.prompt;
	if (pythonPrompt) {
		return { prompt: pythonPrompt, likelySingleLine: true };
	}

	// info 动态结束符
	if (promptTerminator && (lineText === promptTerminator || lineText.trimEnd().endsWith(promptTerminator))) {
		const adjusted = adjustPrompt(lineText, lineText, promptTerminator);
		if (adjusted) {
			return { prompt: adjusted };
		}
	}

	// info cmd（C:\path> 形式）
	const cmdMatch = lineText.match(/^(?<prompt>(\(.+\)\s)?(?:[A-Z]:\\.*>))/);
	if (cmdMatch?.groups?.prompt) {
		return { prompt: cmdMatch.groups.prompt, likelySingleLine: true };
	}

	return undefined;
}

/**
 * 历史消息展示用协议泄漏清理：剥离完整/未闭合的 DeepSeek DSML 调用块与句首控制标记。
 * 流式新消息由主进程增量过滤，本函数作为历史数据与跨端展示的兜底。
 */

/** 竖线（半角/全角） */
const PIPE = '[|｜]';

/** 完整 DSML 调用块（calls/tool_calls/function_calls，允许标签空白与半角/全角竖线） */
const DSML_BLOCK = new RegExp(
	`<\\s*${PIPE}\\s*DSML\\s*${PIPE}\\s*(?:calls|tool_calls|function_calls)[^>]*>[\\s\\S]*?<\\s*\\/\\s*${PIPE}\\s*DSML\\s*${PIPE}\\s*(?:calls|tool_calls|function_calls)\\s*>`,
	'gi',
);

/** 单个 invoke 块（无外层 calls 包裹的情况） */
const DSML_INVOKE_BLOCK = new RegExp(
	`<\\s*${PIPE}\\s*DSML\\s*${PIPE}\\s*invoke\\b[^>]*>[\\s\\S]*?<\\s*\\/\\s*${PIPE}\\s*DSML\\s*${PIPE}\\s*invoke\\s*>`,
	'gi',
);

/** 未闭合的 DSML 调用块：从起始标签到文本末尾整段丢弃 */
const DSML_UNCLOSED = new RegExp(
	`<\\s*${PIPE}\\s*DSML\\s*${PIPE}\\s*(?:calls|tool_calls|function_calls|invoke|parameter)\\b[^>]*>[\\s\\S]*$`,
	'i',
);

/** 孤立 DSML 结构标签 */
const DSML_TAG = new RegExp(`<\\s*\\/?\\s*${PIPE}\\s*DSML\\s*${PIPE}\\s*[^>]*>`, 'gi');

/** 句首/句尾等模型控制标记（如 <｜begin_of_sentence｜>） */
const CONTROL_TOKEN = new RegExp(
	`<\\s*\\/?\\s*${PIPE}\\s*(?:(?:begin|end)\\s*[_▁\\s]*of\\s*[_▁\\s]*sentence|end\\s*[_▁\\s]*of\\s*[_▁\\s]*text|endoftext|eos|bos)\\s*${PIPE}\\s*>`,
	'gi',
);

/** 清理展示文本中的模型协议泄漏 */
export function stripProtocolLeaksForDisplay(content: string): string {
	if (!content) {
		return content;
	}
	const next = content
		.replace(DSML_BLOCK, '')
		.replace(DSML_INVOKE_BLOCK, '')
		.replace(DSML_UNCLOSED, '')
		.replace(DSML_TAG, '')
		.replace(CONTROL_TOKEN, '');
	return next;
}

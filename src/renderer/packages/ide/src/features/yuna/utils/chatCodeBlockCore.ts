/**
 * 会话代码块纯逻辑：语言标签归一与复制按钮状态机。
 */

/** 代码复制按钮状态 */
export type CodeCopyState = 'idle' | 'copying' | 'copied' | 'failed';

/** 代码复制状态迁移事件 */
export type CodeCopyEvent = 'start' | 'success' | 'failure' | 'reset';

/** 复制按钮文案对应的 i18n key */
export type CodeCopyLabelKey =
	| 'agent.codeBlock.copy'
	| 'agent.codeBlock.copied'
	| 'agent.codeBlock.copyFailed';

/** 常见围栏语言简写到规范名的映射 */
const CODE_LANGUAGE_ALIASES: Record<string, string> = {
	js: 'javascript',
	ts: 'typescript',
	py: 'python',
	yml: 'yaml',
	md: 'markdown',
	rb: 'ruby',
	rs: 'rust',
};

/**
 * 拆分代码文本为行：空代码返回空数组，其余按换行切分并保留空行。
 * @param code 围栏原始代码文本
 * @returns 逐行文本数组，行数即数组长度
 */
export function buildCodeLines(code: string): string[] {
	if (code.length === 0) {
		return [];
	}
	return code.split(/\r?\n/);
}

/**
 * 归一围栏语言标识：去掉 language- 前缀、转小写并补全常见简写。
 * @param raw 原始语言标识（可含 language- 前缀或附加类名）
 * @returns 归一后的语言名，未识别返回空串
 */
export function normalizeCodeLanguage(raw: string | null | undefined): string {
	if (!raw) {
		return '';
	}
	const firstToken = raw.trim().split(/\s+/)[0] ?? '';
	const stripped = firstToken.replace(/^language-/i, '').toLowerCase();
	return CODE_LANGUAGE_ALIASES[stripped] ?? stripped;
}

/**
 * 复制按钮状态迁移：仅在空闲态允许开始复制，进行中禁止再次触发。
 * @param state 当前状态
 * @param event 迁移事件
 * @returns 迁移后的状态
 */
export function reduceCodeCopyState(state: CodeCopyState, event: CodeCopyEvent): CodeCopyState {
	if (event === 'start') {
		return state === 'idle' ? 'copying' : state;
	}
	if (event === 'reset') {
		return 'idle';
	}
	if (state !== 'copying') {
		return state;
	}
	if (event === 'success') {
		return 'copied';
	}
	if (event === 'failure') {
		return 'failed';
	}
	return state;
}

/**
 * 判断复制按钮是否应禁用：复制进行中或结果展示期间都不允许重复点击。
 * @param state 当前状态
 * @returns 是否禁用
 */
export function isCodeCopyDisabled(state: CodeCopyState): boolean {
	return state !== 'idle';
}

/**
 * 解析复制按钮当前展示的文案 key。
 * @param state 当前状态
 * @returns 对应 i18n key
 */
export function resolveCodeCopyLabelKey(state: CodeCopyState): CodeCopyLabelKey {
	if (state === 'copied') {
		return 'agent.codeBlock.copied';
	}
	if (state === 'failed') {
		return 'agent.codeBlock.copyFailed';
	}
	return 'agent.codeBlock.copy';
}

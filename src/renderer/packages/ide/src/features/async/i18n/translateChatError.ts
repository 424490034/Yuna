import type { TFunction } from './types';

/** 是否与 App 写入的 `app.errorPrefix` 助手气泡一致（易读样式 / 避免 Agent 解析漏字） */
export function isChatAssistantErrorLine(content: string, t: TFunction): boolean {
	const prefix = t('app.errorPrefix', { message: '' });
	return content.startsWith(prefix);
}

/** 主进程 / Agent 循环发出的固定中文错误 → 词典 key */
const CHAT_ERROR_TO_KEY: Record<string, string> = {
	// info 当前主进程实际错误串映射（原文与标点以 grep 实测为准）
	'当前会话已有进行中的对话，请先等待完成或中止': 'errors.chatInFlight',
	'IDE 设置中尚未配置任何模型': 'errors.modelResolve',
};

/** 动态插值错误串的稳定尾部片段 → 词典 key（模型 / Provider 名称可变，无法精确匹配） */
const CHAT_ERROR_TAIL_TO_KEY: ReadonlyArray<readonly [suffix: string, key: string]> = [
	// info 模型级错误串尾部片段，实测自 resolveIdeModelRuntimeConfig
	['」缺少 Provider 配置', 'errors.modelNoProvider'],
	['」未配置 API Key', 'errors.noOpenAIKey'],
	['」未配置请求名称', 'errors.modelNameEmpty'],
];

export function translateChatError(raw: string, t: TFunction): string {
	// info 去除首尾空白后先做固定错误串精确匹配
	const trimmed = raw.trim();
	const key = CHAT_ERROR_TO_KEY[trimmed];
	if (key) {
		return t(key);
	}
	// info 动态插值错误串按稳定尾部片段匹配
	const tail = CHAT_ERROR_TAIL_TO_KEY.find(([suffix]) => trimmed.endsWith(suffix));
	if (tail) {
		return t(tail[1]);
	}
	return raw;
}

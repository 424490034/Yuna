import type { TFunction } from './types';
import type { ChatErrorKind } from '../types/threadTypes';
import {
	isKindRetryable,
	isResetHintKind,
	resolveChatErrorKind,
	toneForKind,
	type ChatErrorPresentationInput,
	type ChatErrorTone,
} from './chatErrorKind';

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

/** 错误展示结论（标题 / 处置建议 / 重置提示） */
export interface ChatErrorPresentation {
	/** 规范错误类别 */
	kind: ChatErrorKind;
	/** 色调 */
	tone: ChatErrorTone;
	/** 是否建议再次尝试（仅供文案与入口展示参考） */
	retryable: boolean;
	/** 标题文案；空串表示不展示标题（无结构化错误信息时的安全兜底） */
	title: string;
	/** 处置建议文案；空串表示不展示 */
	hint: string;
	/** 重置 / 等待提示；空串表示无可用时间字段 */
	resetHint: string;
}

/** 判断值是否为有限数字 */
function isFiniteNumber(value: unknown): value is number {
	return typeof value === 'number' && Number.isFinite(value);
}

/** 将毫秒时长格式化为本地化短语 */
function formatDuration(ms: number, t: TFunction): string {
	// info 不足一分钟统一提示「即将」
	if (ms < 60_000) {
		return t('errors.chatKind.durationSoon');
	}
	const minutes = Math.ceil(ms / 60_000);
	if (minutes < 60) {
		return t('errors.chatKind.durationMinutes', { count: minutes });
	}
	const hours = Math.ceil(minutes / 60);
	if (hours < 24) {
		return t('errors.chatKind.durationHours', { count: hours });
	}
	return t('errors.chatKind.durationDays', { count: Math.ceil(hours / 24) });
}

/** 生成额度 / 限流的重置或等待提示 */
function buildResetHint(
	input: ChatErrorPresentationInput,
	kind: ChatErrorKind,
	t: TFunction,
): string {
	if (!isResetHintKind(kind)) {
		return '';
	}
	const now = input.now ?? Date.now();
	const resetsAtMs = input.error?.resetsAtMs;
	// info 绝对重置时间：仅在未来时展示剩余时长
	if (isFiniteNumber(resetsAtMs) && resetsAtMs > now) {
		return t('errors.chatKind.resetIn', { duration: formatDuration(resetsAtMs - now, t) });
	}
	const retryAfterMs = input.error?.retryAfterMs;
	// info 相对等待时间：正数才展示
	if (isFiniteNumber(retryAfterMs) && retryAfterMs > 0) {
		return t('errors.chatKind.retryAfterIn', {
			duration: formatDuration(retryAfterMs, t),
		});
	}
	return '';
}

/**
 * 生成错误气泡展示结论（标题 / 色调 / 处置建议 / 重置提示）。
 * info 无结构化错误信息时不展示标题，保持安全兜底。
 */
export function describeChatError(
	input: ChatErrorPresentationInput,
	t: TFunction,
): ChatErrorPresentation {
	const { error } = input;
	// info 无结构化信息：不臆测类别，仅原样展示正文
	if (!error) {
		return {
			kind: 'unknown',
			tone: 'neutral',
			retryable: false,
			title: '',
			hint: '',
			resetHint: '',
		};
	}
	const kind = resolveChatErrorKind(input);
	const retryable = error.retryable ?? isKindRetryable(kind);
	return {
		kind,
		tone: toneForKind(kind),
		retryable,
		title: t(`errors.chatKind.title.${kind}`),
		hint: t(`errors.chatKind.hint.${kind}`),
		resetHint: buildResetHint(input, kind, t),
	};
}

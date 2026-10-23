/**
 * credentialRedactionCore — 出站凭证脱敏纯函数
 *
 * 历史消息（工具结果/用户粘贴）可能携带 API token；再次发给 LLM 上游会扩大
 * 泄漏面（部分网关还会以 invalid_prompt 安全策略拒收）。此处对出站文本做
 * 形态识别 + 熵值校验后替换为分类占位符。开关由 host 决定（默认关）：
 * edit 类工具的 old_string 依赖真实字节匹配，host 需权衡后显式开启。
 */

import type { LanguageModelV3Prompt } from '@ai-sdk/provider';

/**
 * 凭证形态正则（GitHub/GitLab/OpenAI/Anthropic 四类常用前缀）：
 * 边界防粘连（前后不得为标识符字符/星号/连字符），保证替换不破坏邻近文本。
 */
const SENSITIVE_TOKEN_RE =
	/(?<![a-zA-Z0-9_*-])(gh[opusr]_[a-zA-Z0-9_*]{36,}|github_pat_[a-zA-Z0-9_*]{36,}|glpat-[a-zA-Z0-9_*-]{20,}|sk-proj-[a-zA-Z0-9_*-]{36,}|sk-ant-[a-zA-Z0-9_*-]{36,}|sk-[a-zA-Z0-9_*-]{48,})(?![a-zA-Z0-9_*-])/gi;

/** 前缀长度表（熵值校验用：仅对前缀后的密文段判定） */
function prefixLengthOf(lower: string): number {
	if (lower.startsWith('github_pat_')) return 'github_pat_'.length;
	if (lower.startsWith('glpat-')) return 'glpat-'.length;
	if (lower.startsWith('sk-proj-')) return 'sk-proj-'.length;
	if (lower.startsWith('sk-ant-')) return 'sk-ant-'.length;
	if (lower.startsWith('gh')) return 4;
	return 3;
}

/**
 * 合理熵值判定（防误伤）：密文段为全星号（脱敏工具产物）直接放行替换；
 * 否则要求至少含两类字符（大小写/数字/连下划线），纯重复串不视为凭证。
 */
function hasPlausibleCredentialEntropy(token: string): boolean {
	const lower = token.toLowerCase();
	const secret = token.slice(prefixLengthOf(lower));
	if (/^\*+$/.test(secret)) return true;
	return [/[a-z]/, /[A-Z]/, /\d/, /[_-]/].filter((pattern) => pattern.test(secret)).length >= 2;
}

/** 分类占位符（按前缀路由，未知形态用通用占位） */
function placeholderFor(token: string): string {
	const lower = token.toLowerCase();
	if (lower.startsWith('gh')) return '[github_token_redacted]';
	if (lower.startsWith('gl')) return '[gitlab_token_redacted]';
	if (lower.startsWith('sk-ant-')) return '[anthropic_token_redacted]';
	if (lower.startsWith('sk')) return '[openai_token_redacted]';
	return '[token_redacted]';
}

/**
 * 文本凭证脱敏：
 * - 开关关闭 → 原样返回（host 未启用，edit 类工具字节匹配不受影响）；
 * - 开启 → 形态命中且熵值达标的串替换为分类占位符。
 */
export function redactSensitiveCredentials(text: string, enabled: boolean): string {
	if (!enabled || !text) {
		return text;
	}
	return text.replace(SENSITIVE_TOKEN_RE, (match) => {
		if (!hasPlausibleCredentialEntropy(match)) {
			return match;
		}
		return placeholderFor(match);
	});
}

/** 文本 part 形态判定（宽容读取 text 字段） */
function isTextPartWithText(part: unknown): part is { type: string; text: string } {
	return (
		!!part &&
		typeof part === 'object' &&
		(part as { type?: unknown }).type === 'text' &&
		typeof (part as { text?: unknown }).text === 'string'
	);
}

/**
 * prompt 级文本脱敏（copy-on-write）：
 * - 遍历所有消息的 text part 应用脱敏；
 * - 无任何变更时原引用返回（历史几乎不含凭证，避免每请求全量拷贝）。
 */
export function redactTextPartsInPrompt(
	prompt: LanguageModelV3Prompt,
	enabled: boolean
): LanguageModelV3Prompt {
	if (!enabled) {
		return prompt;
	}
	let changed = false;
	const out = prompt.map((message) => {
		if (!Array.isArray(message.content)) {
			return message;
		}
		let messageChanged = false;
		const newContent = message.content.map((part) => {
			if (isTextPartWithText(part)) {
				const redacted = redactSensitiveCredentials(part.text, enabled);
				if (redacted !== part.text) {
					messageChanged = true;
					return { ...part, text: redacted };
				}
			}
			return part;
		});
		if (messageChanged) {
			changed = true;
			return { ...message, content: newContent };
		}
		return message;
	});
	return changed ? (out as LanguageModelV3Prompt) : prompt;
}

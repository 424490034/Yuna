/**
 * requestCompatCore — 请求组装兼容层纯函数（视觉占位 / 输出钳制常量）
 *
 * 视觉守卫：文本模型收到图片附件时剥离图片并注入占位文本（模型可感知图片存在），
 * 防 image_url/input_image 触发上游 400。输出钳制：目录 maxTokens 常为上下文窗口
 * 而非真实输出上限（OpenRouter 类上游按全量收会 400），provider 级统一钳制。
 */

/** 非视觉模型图片剥离后的占位文本（通用语义，模型可理解图片被省略） */
export const NON_VISION_IMAGE_PLACEHOLDER =
	'[image omitted: model does not support vision]';

/**
 * OpenAI 系端点（completions/responses）单请求输出 token 天花板：
 * 目录 maxTokens 常为上下文窗口口径，超出真实输出上限会被上游 400 或计费异常。
 */
export const OPENAI_PROVIDER_MAX_OUTPUT_TOKENS = 64_000;

/** 输出上限钳制：请求值与 provider 天花板取较小者（非正数回退天花板） */
export function clampProviderOutputTokens(requested: number): number {
	if (!Number.isFinite(requested) || requested <= 0) {
		return OPENAI_PROVIDER_MAX_OUTPUT_TOKENS;
	}
	return Math.min(Math.floor(requested), OPENAI_PROVIDER_MAX_OUTPUT_TOKENS);
}

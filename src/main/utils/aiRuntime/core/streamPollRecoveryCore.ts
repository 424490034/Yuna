/**
 * streamPollRecoveryCore — 流断后台轮询恢复纯函数
 *
 * Responses API background:true 受理后服务端继续执行：流在首事件（携带
 * 响应 id）之后断开时，可按 id 轮询最终结果挽回本轮产出，而非直接失败。
 * 纯函数便于单测：判定可行性 + 解析轮询响应；HTTP 轮询由模型层执行。
 */

/** 轮询响应体形状（Responses 非流结果子集） */
export interface PolledResponsesResult {
	id?: string;
	status?: string;
	output_text?: string;
	output?: Array<{
		type?: string;
		content?: Array<{ type?: string; text?: string }>;
	}>;
	usage?: {
		input_tokens?: number;
		output_tokens?: number;
		total_tokens?: number;
	};
}

/**
 * 恢复可行性判定：
 * - 必须已拿到响应 id（首事件 response.created 已到 = 服务端已受理）；
 * - 首事件已到才轮询（未到即断说明请求未被受理，重试更合适）。
 */
export function shouldPollForRecovery(
	responseId: string | undefined,
	firstEventSeen: boolean
): boolean {
	return !!responseId && firstEventSeen;
}

/** 从 message 输出项提取文本 */
function readMessageText(item: NonNullable<PolledResponsesResult['output']>[number]): string {
	if (!Array.isArray(item.content)) {
		return '';
	}
	return item.content
		.filter((part) => part.type === 'output_text' && part.text)
		.map((part) => part.text ?? '')
		.join('\n');
}

/**
 * 解析轮询响应：
 * - 仅 completed 可挽回（in_progress 未完成不该注入半成品，failed 无产出）；
 * - 文本取 output_text 优先，回退 output[].message 聚合；
 * - 非 completed 返回 null（调用方保持原失败路径）。
 */
export function parsePolledResponse(
	body: PolledResponsesResult | undefined
): { text: string; finishReason: string; usage: PolledResponsesResult['usage'] } | null {
	if (!body || body.status !== 'completed') {
		return null;
	}
	let text = typeof body.output_text === 'string' ? body.output_text : '';
	if (!text && Array.isArray(body.output)) {
		text = body.output
			.filter((item) => item.type === 'message')
			.map(readMessageText)
			.filter(Boolean)
			.join('\n');
	}
	return { text, finishReason: 'stop', usage: body.usage };
}

/**
 * leakedThinkingCore — 流式思考泄漏投影状态机
 *
 * 部分供应商把推理标记（<think> / ```thinking）泄漏进可见文本通道而非
 * 结构化 thinking 块。此处对 text-start/text-delta 流做实时投影：
 * - 检出泄漏 opener → 已发文本撤回转投 thinking 通道，后续 delta 走 thinking；
 * - 检出闭标签 → thinking 收束，正文回投 text 通道；
 * - 预填 opener 场景（DeepSeek-R1/Qwen3 只吐闭标签）→ 已发文本整体转 thinking；
 * - 无泄漏直通（幂等，二次包装无害）。
 * 非流式 part（tool-call/finish 等）原样转发。
 */

import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';

/** 泄漏 opener 形态（含围栏与标签两类） */
const THINKING_OPENERS = ['<think>', '```thinking', '``` thinking'] as const;

/** 闭标签形态 */
const THINKING_CLOSERS = ['</think>', '```'] as const;

/** 投影器状态 */
type ProjectorPhase = 'idle' | 'text' | 'thinking';

/** 单 part 便捷形态 */
type Part = LanguageModelV3StreamPart;

/** 创建流式泄漏投影器（每请求一个实例，按 delta 顺序喂入） */
export function createLeakedThinkingProjector() {
	let phase: ProjectorPhase = 'idle';
	/** 已累积文本（text-start 后未收束内容；预填 opener 反向修复时整体转 thinking） */
	let textBuffer = '';
	/** thinking 通道块 id（投影产出用） */
	const thinkingId = 'leaked-thinking';
	/** text 通道块 id（保持上游 id，回投正文复用） */
	let textId = '';
	/** 已在 thinking 通道发过 start（收束前幂等） */
	let thinkingStarted = false;

	/** 发出 text 收束 + thinking 开启 + 缓冲内容转投 */
	function enterThinking(bufferedText: string): Part[] {
		const out: Part[] = [];
		if (phase === 'text') {
			out.push({ type: 'text-end', id: textId } as unknown as Part);
		}
		out.push({ type: 'thinking-start', id: thinkingId } as unknown as Part);
		thinkingStarted = true;
		if (bufferedText) {
			out.push({ type: 'thinking-delta', id: thinkingId, delta: bufferedText } as unknown as Part);
		}
		phase = 'thinking';
		return out;
	}

	/** thinking 收束 + text 通道重新开启 */
	function exitThinking(): Part[] {
		const out: Part[] = [];
		if (thinkingStarted) {
			out.push({ type: 'thinking-end', id: thinkingId } as unknown as Part);
			thinkingStarted = false;
		}
		out.push({ type: 'text-start', id: textId } as unknown as Part);
		phase = 'text';
		return out;
	}

	/** 在 buffer 中检测 opener（返回命中前缀；无命中 null） */
	function findOpener(text: string): string | null {
		for (const opener of THINKING_OPENERS) {
			const idx = text.indexOf(opener);
			if (idx >= 0) {
				return text.slice(0, idx);
			}
		}
		return null;
	}

	/**
	 * 喂入一个流 part，返回投影后的 part 序列（0..n 个）。
	 * 仅处理 text-start/text-delta；其余原样透传。
	 */
	function feed(part: Part): Part[] {
		if (part.type === 'text-start') {
			textId = (part as { id?: string }).id ?? '';
			phase = 'text';
			textBuffer = '';
			return [part];
		}
		if (part.type === 'text-delta') {
			const delta = (part as { delta?: string }).delta ?? '';
			if (phase === 'thinking') {
				// info thinking 通道内：闭标签收束，正文回投 text
				const closeIdx = THINKING_CLOSERS.map((c) => delta.indexOf(c)).filter((i) => i >= 0);
				if (closeIdx.length > 0) {
					const idx = Math.min(...closeIdx);
					const closer = THINKING_CLOSERS.find((c) => delta.startsWith(c, idx));
					const rest = closer ? delta.slice(idx + closer.length) : '';
					const out: Part[] = [];
					const inner = delta.slice(0, idx);
					if (inner) {
						out.push({ type: 'thinking-delta', id: thinkingId, delta: inner } as unknown as Part);
					}
					out.push(...exitThinking());
					if (rest) {
						out.push({ type: 'text-delta', id: textId, delta: rest } as unknown as Part);
					}
					return out;
				}
				return [{ type: 'thinking-delta', id: thinkingId, delta } as unknown as Part];
			}
			// info text 通道：检出 opener → 撤回缓冲转 thinking；闭标签且无 opener（预填场景）反向修复
			textBuffer += delta;
			const openerPrefix = findOpener(delta);
			if (openerPrefix !== null) {
				const out: Part[] = [];
				if (openerPrefix) {
					out.push({ type: 'text-delta', id: textId, delta: openerPrefix } as unknown as Part);
				}
				// info 缓冲 = 已发 + 本次 opener 前缀；thinking 内容从 opener 之后开始
				textBuffer = '';
				out.push(...enterThinking(''));
				const afterOpener = THINKING_OPENERS.map((o) =>
					delta.startsWith(o, delta.length - (delta.length - delta.indexOf(o)) >= 0 ? delta.indexOf(o) : -1)
				).length;
				void afterOpener;
				const hit = THINKING_OPENERS.find((o) => delta.includes(o));
				const tail = hit ? delta.slice(delta.indexOf(hit) + hit.length) : '';
				if (tail) {
					out.push({ type: 'thinking-delta', id: thinkingId, delta: tail } as unknown as Part);
				}
				return out;
			}
			// info 预填 opener：先到正文后到闭标签 → 已发文本整体转 thinking
			const closeIdx = THINKING_CLOSERS.map((c) => textBuffer.indexOf(c)).filter((i) => i >= 0);
			if (closeIdx.length > 0) {
				const idx = Math.min(...closeIdx);
				const closer = THINKING_CLOSERS.find((c) => textBuffer.startsWith(c, idx));
				const reasoning = textBuffer.slice(0, idx);
				const rest = closer ? textBuffer.slice(idx + closer.length) : '';
				textBuffer = '';
				const out: Part[] = [];
				out.push(...enterThinking(reasoning));
				// info 正文跟随闭标签：thinking 收束后 text 通道重开
				if (rest) {
					out.push(...exitThinking());
					out.push({ type: 'text-delta', id: textId, delta: rest } as unknown as Part);
				}
				return out;
			}
			return [part];
		}
		if (part.type === 'text-end') {
			const out: Part[] = [];
			if (phase === 'thinking') {
				if (thinkingStarted) {
					out.push({ type: 'thinking-end', id: thinkingId } as unknown as Part);
					thinkingStarted = false;
				}
				phase = 'idle';
				return out;
			}
			phase = 'idle';
			return [part];
		}
		return [part];
	}

	return { feed };
}

/** 包装异步流：逐 part 投影（无泄漏直通语义） */
export async function* projectLeakedThinking(
	stream: AsyncIterable<Part>
): AsyncGenerator<Part> {
	const projector = createLeakedThinkingProjector();
	for await (const part of stream) {
		for (const projected of projector.feed(part)) {
			yield projected;
		}
	}
}

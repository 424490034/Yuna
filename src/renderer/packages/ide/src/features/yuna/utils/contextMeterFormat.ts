import type { ComposerImageMeta, ComposerSegment } from '../utils/composerSegments';
import { skillInvocationWire, slashCommandWire } from '../utils/composerSegments';
import { isImagePath, type UserMessagePart } from '../utils/messageParts';
import { isStructuredAssistantMessage, parseAgentAssistantPayload } from '../utils/agentStructuredMessage';
// info 与主进程共享模块同口径：缺省窗口 / 1M 上限 / 模型家族启发式 / 压缩阈值（计量条与压缩侧口径一致）
import {
  clampIdeMaxOutputTokens,
  computeCompactTokenLimit,
  countCjkChars,
  DEFAULT_IDE_CONTEXT_WINDOW_TOKENS,
  MAX_IDE_CONTEXT_WINDOW_TOKENS,
  heuristicContextWindowTokens,
} from '../../../../../../../shared/ai/ideContextWindow';
// info token 折算统一走共享 token 核心，避免渲染层与主进程 CJK 口径分叉
import { estimateTokensFromCjkStats } from '../../../../../../../shared/ai/tokenCore';
// info 上下文分级纯函数与展示格式化：环与底栏共用同一口径
import { resolveContextLevelDetail, type ContextLevelDetail } from './contextLevel';
import { formatTokenCountShort } from './tokenFormat';

/** 模型家族上下文窗口启发式（透传共享模块；主进程压缩侧同口径） */
export { heuristicContextWindowTokens };

/** 模型条目窗口解析所需的最小形状（仅取窗口折算用到的字段，避免此处耦合完整条目类型） */
type ContextWindowEntryLike = {
  requestName?: string;
  contextWindowTokens?: number;
  maxOutputTokens?: number;
};

/** 窗口解析结果：名义窗口 / 压缩阈值 / 展示元信息 */
export type ResolvedContextWindow = {
  /** 名义上下文窗口（token；已应用「更大上下文」扩展） */
  windowTokens: number;
  /** 压缩触发上限（token；计量条环形进度上限，与主进程压缩判定同一刻度） */
  thresholdTokens: number;
  /** 参与阈值折算的输出上限（token） */
  maxOutputTokens: number;
  /** 未在设置中填写上下文窗口（展示用缺省口径提示） */
  isDefaultMax: boolean;
  /** 已开启「更大上下文」 */
  isMaxContext: boolean;
};

/**
 * 解析会话生效模型的上下文窗口与压缩阈值（纯函数）：
 * 窗口优先级与主进程一致 —— `[1m]` 后缀(1M) > 条目手填 > 模型家族启发式 > 缺省 200k；
 * 「更大上下文」开启时窗口扩展至不低于 1M；阈值直接复用主进程 computeCompactTokenLimit，
 * 使「已用到达上限」与「主进程即将触发压缩」严格落在同一刻度。
 *
 * @param modelId 会话生效模型条目 id（会话覆盖优先，其次全局默认）
 * @param entries 全量模型条目（按 id 匹配）
 * @param maxContextEnabled 该条目是否已开启「更大上下文」
 */
export function resolveContextWindowForMeter(args: {
  modelId: string;
  entries: ReadonlyArray<ContextWindowEntryLike & { id: string }>;
  maxContextEnabled: boolean;
}): ResolvedContextWindow | null {
  const modelId = args.modelId.trim();
  if (!modelId) {
    return null;
  }
  const entry = args.entries.find((e) => e.id === modelId);
  const raw = entry?.contextWindowTokens;
  const configuredBase =
    raw != null && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
  // info 模型家族启发式（与主进程压缩窗口同口径）：requestName 取尾段纯模型名后判定
  const pureModelId = (entry?.requestName ?? '').split('/').pop() ?? '';
  // info 窗口优先级与主进程一致：[1m] 后缀(1M) > 条目手填 > 家族启发式 > 缺省
  const base = /\[1m\]/i.test(pureModelId)
    ? MAX_IDE_CONTEXT_WINDOW_TOKENS
    : (configuredBase ?? heuristicContextWindowTokens(pureModelId) ?? null);
  const windowTokens = args.maxContextEnabled
    ? Math.max(base ?? 0, MAX_IDE_CONTEXT_WINDOW_TOKENS)
    : (base ?? DEFAULT_IDE_CONTEXT_WINDOW_TOKENS);
  const maxOutputTokens = clampIdeMaxOutputTokens(entry?.maxOutputTokens);
  return {
    windowTokens,
    thresholdTokens: computeCompactTokenLimit(windowTokens, maxOutputTokens),
    maxOutputTokens,
    isDefaultMax: configuredBase == null,
    isMaxContext: args.maxContextEnabled,
  };
}

/** 上下文用量文案三件套（已用 / 上限 / 百分比），环与底栏共用 */
export interface ContextMeterUsageText {
  /** 已用 token 文案 */
  used: string;
  /** 上限 token 文案（环为压缩阈值，底栏为窗口） */
  max: string;
  /** 百分比文案（分母无效时为 null） */
  percent: string | null;
}

/** 计算上下文等级（环与底栏共用同一纯函数；limit 按各自分母传入） */
export function resolveContextMeterLevel(args: {
  used: number;
  limit?: number | null;
}): ContextLevelDetail {
  return resolveContextLevelDetail({ used: args.used, limit: args.limit });
}

/** 计算环形填充比例：以压缩阈值为满格，超限封顶 1；缺数据返回 0 */
export function computeContextMeterRatio(used: number, maxTokens: number): number {
  // info 上限非法时无可绘制的进度，回退为 0
  if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
    return 0;
  }
  const safeUsed = Number.isFinite(used) && used > 0 ? used : 0;
  return Math.min(1, Math.max(0, safeUsed / maxTokens));
}

/** 统一格式化上下文用量文案；环提示与底栏标签共用，避免 used/max/百分比口径分叉 */
export function formatContextUsageText(args: {
  used: number;
  max: number;
  percent: number | null;
}): ContextMeterUsageText {
  // info 百分比非法或缺失时置空，避免 NaN 进入文案
  const percent =
    args.percent != null && Number.isFinite(args.percent)
      ? String(Math.round(args.percent))
      : null;
  return {
    used: formatTokenCountShort(args.used),
    max: formatTokenCountShort(args.max),
    // info 百分比展示取整，避免过长小数挤压状态条
    percent,
  };
}

/**
 * 结构化 tool result 中 `image` 块的固定 token 预算。与 claude-code
 * `tokenEstimation.ts` 的 `IMAGE_MAX_TOKEN_SIZE = 2000` 一致：base64 图片在 JSON 字符串里
 * 会被 char/4 估算成几十万 token（1MB ≈ 1.33M base64 chars → ~325k tokens）而 API 真实
 * 计费仅 ~2000，留作保守上界，避免 view_image 后上下文条直接爆掉。
 */
const STRUCTURED_TOOL_IMAGE_TOKENS = 2000;

/** 估算置信度：high=纯文本或图片元数据齐全，medium=图片尺寸缺失使用保守兜底，low=未知模型计价等更弱估算。 */
export type EstimateConfidence = 'high' | 'medium' | 'low';

export type ContextEstimate = {
	tokens: number;
	confidence: EstimateConfidence;
	/** 是否为等待主进程权威用量期间的回退估算（UI 展示「估算中」，避免误读为精确值） */
	pendingAuthoritative?: boolean;
};

/** 将 token 数格式化为 K / M 展示：统一走共享 token 格式化，保留旧导出名供调用点兼容 */
export { formatTokenCountShort };

/** 与主进程 `compressForSend` 一致：按字符 /4 粗估 token */
export function estimateTokensFromCharLength(charCount: number): number {
	return Math.ceil(Math.max(0, charCount) / 4);
}

/**
 * 单张图片 token 估算（参考 OpenAI high-detail：先按最长边 ≤ 2048、最短边 ≤ 768 缩放，
 * 再按 512×512 瓦片计 170 token/块 + 基础 85）。用作供应商无关的保守上界，三家服务商都能覆盖。
 */
export function estimateImageTokens(meta: ComposerImageMeta | undefined): ContextEstimate {
	const w = meta?.width ?? 0;
	const h = meta?.height ?? 0;
	if (!meta || w <= 0 || h <= 0) {
		return { tokens: 1536, confidence: 'medium' };
	}
	const longest = Math.max(w, h);
	const shortest = Math.min(w, h);
	const scale = Math.min(1, 2048 / longest, 768 / shortest);
	const tilesW = Math.max(1, Math.ceil((w * scale) / 512));
	const tilesH = Math.max(1, Math.ceil((h * scale) / 512));
	const tiles = tilesW * tilesH;
	return { tokens: 85 + 170 * tiles, confidence: 'high' };
}

function downgradeConfidence(a: EstimateConfidence, b: EstimateConfidence): EstimateConfidence {
	if (a === 'low' || b === 'low') {
		return 'low';
	}
	if (a === 'medium' || b === 'medium') {
		return 'medium';
	}
	return 'high';
}

function isComposerImageSegment(segment: Extract<ComposerSegment, { kind: 'file' }>): boolean {
	return !!segment.imageMeta || isImagePath(segment.path);
}

/** 组合器片段的文本字符数（不含图片 token） */
export function estimateComposerSegmentsCharLength(segments: ReadonlyArray<ComposerSegment>): number {
	let n = 0;
	for (const s of segments) {
		if (s.kind === 'text') {
			n += s.text.length;
		} else if (s.kind === 'file') {
			if (!isComposerImageSegment(s)) {
				n += s.path.length;
			}
		} else if (s.kind === 'skill') {
			n += s.slug.length + 3;
		} else if (s.kind === 'command') {
			n += slashCommandWire(s.command).length;
		} else if (s.kind === 'model_mention') {
			// info 模型提及：按 wire token（@model:selector）长度计入
			n += s.selector.length + 7;
		} else if (s.kind === 'paste') {
			// info 粘贴附件：发送时全文注入正文，按 wire token + 全文计入
			n += s.name.length + 14 + s.text.length;
		} else if (s.kind === 'dsh_reference') {
			// DSH 插件引用按展示标签近似计入
			n += s.label.length + 4;
		} else {
			// info 知识库引用（整库/文档）：按名称长度近似计入
			n += s.name.length + 4;
		}
	}
	return n;
}

/** 组合器片段里所有图片 token 累加（附带整体置信度） */
export function estimateComposerSegmentsImageTokens(segments: ReadonlyArray<ComposerSegment>): ContextEstimate {
	let tokens = 0;
	let confidence: EstimateConfidence = 'high';
	for (const s of segments) {
		if (s.kind !== 'file' || !isComposerImageSegment(s)) {
			continue;
		}
		const est = estimateImageTokens(s.imageMeta);
		tokens += est.tokens;
		confidence = downgradeConfidence(confidence, est.confidence);
	}
	return { tokens, confidence };
}

/**
 * 解析结构化 assistant payload，把图片 base64 与文本内容分开计数（含 CJK 加权统计）。
 * 返回 null 表示 content 不是结构化格式，由调用方走旧的 `content.length` 兜底。
 */
function structuredAssistantStats(content: string): { textChars: number; textCjk: number; imageCount: number } | null {
	if (!isStructuredAssistantMessage(content)) {
		return null;
	}
	const payload = parseAgentAssistantPayload(content);
	if (!payload) {
		return null;
	}
	let textChars = 0;
	let textCjk = 0;
	let imageCount = 0;
	for (const part of payload.parts) {
		if (part.type === 'text') {
			textChars += part.text.length;
			textCjk += countCjkChars(part.text);
			continue;
		}
		// tool 调用：name + args(JSON) + 文本 result 都按字符算入文本；resultStructured 中
		// 的 `image` 改用固定预算，避免 base64 数据被当作普通文本计成天文数字。
		const nameChars = part.name.length;
		const argsChars = JSON.stringify(part.args).length;
		const resultChars = part.result.length;
		textChars += nameChars + argsChars + resultChars;
		textCjk += countCjkChars(part.name) + countCjkChars(JSON.stringify(part.args)) + countCjkChars(part.result);
		if (Array.isArray(part.resultStructured)) {
			for (const block of part.resultStructured) {
				const t = (block as { type?: unknown }).type;
				if (t === 'image') {
					imageCount += 1;
				} else if (t === 'text') {
					const text = String((block as { text?: unknown }).text ?? '');
					textChars += text.length;
					textCjk += countCjkChars(text);
				}
			}
		}
	}
	return { textChars, textCjk, imageCount };
}

/**
 * 统计用户消息 parts 的文本量。
 * parts 来自持久化快照，可能因历史脏数据或外部写入而缺字段；此处按「估算只可少计、不可抛错」
 * 口径逐字段兜底，避免单条畸形记录让整个工作区渲染崩溃。
 */
function estimateUserPartsTextStats(parts: ReadonlyArray<UserMessagePart>): { chars: number; cjk: number } {
	let chars = 0;
	let cjk = 0;
	const readText = (value: unknown): string => (typeof value === 'string' ? value : '');
	for (const part of parts) {
		if (part.kind === 'text') {
			const text = readText(part.text);
			chars += text.length;
			cjk += countCjkChars(text);
		} else if (part.kind === 'command') {
			const wire = readText(slashCommandWire(part.command));
			chars += wire.length;
			cjk += countCjkChars(wire);
		} else if (part.kind === 'skill_invoke') {
			const wire = readText(skillInvocationWire(part.slug));
			chars += wire.length;
			cjk += countCjkChars(wire);
		} else if (part.kind === 'file_ref') {
			const relPath = readText(part.relPath);
			chars += relPath.length + 1;
			cjk += countCjkChars(relPath);
		} else if (part.kind === 'paste_ref') {
			// info 粘贴附件：发送时全文注入正文，按名称 + 全文计入文本量
			const name = readText(part.name);
			const text = readText(part.text);
			chars += name.length + 14 + text.length;
			cjk += countCjkChars(name) + countCjkChars(text);
		}
	}
	return { chars, cjk };
}

function imageMetaFromUserPart(part: Extract<UserMessagePart, { kind: 'image_ref' }>): ComposerImageMeta {
	return {
		mimeType: part.mimeType,
		sizeBytes: part.sizeBytes,
		width: part.width,
		height: part.height,
		sha256: part.sha256,
	};
}

function estimateMessagesTextStats(
	messages: ReadonlyArray<{ role?: 'user' | 'assistant'; content: string; parts?: UserMessagePart[] }>
): { chars: number; cjk: number } {
	let chars = 0;
	let cjk = 0;
	for (const message of messages) {
		if (message.role === 'assistant') {
			const stats = structuredAssistantStats(message.content);
			if (stats) {
				chars += stats.textChars;
				cjk += stats.textCjk;
				continue;
			}
		}
		const partsStats =
			message.parts && message.parts.length > 0
				? estimateUserPartsTextStats(message.parts)
				: { chars: message.content.length, cjk: countCjkChars(message.content) };
		chars += partsStats.chars;
		cjk += partsStats.cjk;
	}
	return { chars, cjk };
}

/** 文本 token 估算（CJK 1 token/字，其余 chars/4；委托共享 token 核心，与主进程同口径） */
function textTokensFromStats(stats: { chars: number; cjk: number }): number {
	return estimateTokensFromCjkStats({ chars: stats.chars, cjk: stats.cjk });
}

/** 组合器片段的文本 token 估算（含 CJK 加权；图片走独立估算） */
function estimateComposerSegmentsTextStats(segments: ReadonlyArray<ComposerSegment>): { chars: number; cjk: number } {
	let chars = 0;
	let cjk = 0;
	for (const s of segments) {
		if (s.kind === 'text') {
			chars += s.text.length;
			cjk += countCjkChars(s.text);
		} else if (s.kind === 'file') {
			if (!isComposerImageSegment(s)) {
				chars += s.path.length;
				cjk += countCjkChars(s.path);
			}
		} else if (s.kind === 'skill') {
			const wire = s.slug.length + 3;
			chars += wire;
			cjk += countCjkChars(s.slug);
		} else if (s.kind === 'command') {
			const wire = slashCommandWire(s.command).length;
			chars += wire;
			cjk += 0;
		} else if (s.kind === 'model_mention') {
			// info 模型提及：按 wire token（@model:selector）长度计入
			chars += s.selector.length + 7;
			cjk += countCjkChars(s.selector);
		} else if (s.kind === 'paste') {
			// info 粘贴附件：发送时全文注入正文，按 wire token + 全文计入文本量
			chars += s.name.length + 14 + s.text.length;
			cjk += countCjkChars(s.name) + countCjkChars(s.text);
		} else if (s.kind === 'dsh_reference') {
			// DSH 插件引用按展示标签近似计入
			chars += s.label.length + 4;
			cjk += countCjkChars(s.label);
		} else {
			// info 知识库引用（整库/文档）：按名称长度近似计入
			chars += s.name.length + 4;
			cjk += countCjkChars(s.name);
		}
	}
	return { chars, cjk };
}

function estimateMessageImageTokens(
	messages: ReadonlyArray<{ role?: 'user' | 'assistant'; content: string; parts?: UserMessagePart[] }>
): ContextEstimate {
	let tokens = 0;
	let confidence: EstimateConfidence = 'high';
	for (const message of messages) {
		if (message.role === 'assistant') {
			const stats = structuredAssistantStats(message.content);
			if (stats && stats.imageCount > 0) {
				tokens += stats.imageCount * STRUCTURED_TOOL_IMAGE_TOKENS;
				// tool result 里的 image 块没有 width/height，固定预算属保守估计 → medium
				confidence = downgradeConfidence(confidence, 'medium');
			}
			continue;
		}
		for (const part of message.parts ?? []) {
			if (part.kind !== 'image_ref') {
				continue;
			}
			const est = estimateImageTokens(imageMetaFromUserPart(part));
			tokens += est.tokens;
			confidence = downgradeConfidence(confidence, est.confidence);
		}
	}
	return { tokens, confidence };
}

/**
 * 计算输入区草稿片段的 token 估算（不含历史消息）
 * 仅在权威用量只覆盖历史、输入区草稿尚未发送时用于渲染层本地补齐。
 */
export function computeComposerDraftEstimate(
  segments: ReadonlyArray<ComposerSegment>,
): ContextEstimate {
  const imageEst = estimateComposerSegmentsImageTokens(segments);
  return {
    tokens: textTokensFromStats(estimateComposerSegmentsTextStats(segments)) + imageEst.tokens,
    confidence: imageEst.confidence,
  };
}

/**
 * 仅估算历史消息 token（不含输入草稿）。
 * 供输入区按「消息引用变化」缓存，避免每次按键/输入法合成更新都重扫整段历史。
 */
export function computeMessageContextUsedEstimate(
  messages: ReadonlyArray<{ role?: 'user' | 'assistant'; content: string; parts?: UserMessagePart[] }>,
): ContextEstimate {
  const textTokens = textTokensFromStats(estimateMessagesTextStats(messages));
  const imageEst = estimateMessageImageTokens(messages);
  return {
    tokens: textTokens + imageEst.tokens,
    confidence: imageEst.tokens > 0 ? imageEst.confidence : 'high',
  };
}

/** 合并历史消息与输入草稿估算（token 相加，置信度取较低档） */
export function mergeContextEstimates(a: ContextEstimate, b: ContextEstimate): ContextEstimate {
  return {
    tokens: a.tokens + b.tokens,
    confidence: downgradeConfidence(a.confidence, b.confidence),
  };
}

/**
 * 底部输入区上下文环：会话正文 + 草稿 composer（与压缩估算同思路）。
 * streaming / streamingThinking 已迁至 streamingStore，不再参与 App 级的实时估算；
 * 每次 token 都累进会触发 App 重渲染，且端到端对用户感知影响极小，下一轮持久化后自然计入。
 *
 * 多模态：历史消息与草稿都优先基于结构化图片元数据估算；图片不再按 `@path` 字符长度计成本。
 */
export function computeComposerContextUsedEstimate(args: {
	messages: ReadonlyArray<{ role?: 'user' | 'assistant'; content: string; parts?: UserMessagePart[] }>;
	composerSegments: ReadonlyArray<ComposerSegment>;
	/** 已知非消息前缀（system prompt + 工具定义）估算：回退时补齐，避免与主进程权威口径数量级跳变 */
	nonMessagePrefixTokens?: number;
}): ContextEstimate {
	const prefixTokens = Math.max(0, args.nonMessagePrefixTokens ?? 0);
	const merged = mergeContextEstimates(
		computeMessageContextUsedEstimate(args.messages),
		computeComposerDraftEstimate(args.composerSegments),
	);
	return {
		tokens: merged.tokens + prefixTokens,
		confidence: merged.confidence,
	};
}

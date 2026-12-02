/**
 * snapcompactReaderViewCore — snapcompact 按读取方视图选择（纯函数，无 IO）
 *
 * 归档同时产出两类视图：
 * - 图像线：归档帧（视觉模型读取）；
 * - 文本线：归档文本替代帧（非视觉模型读取）。
 * 本模块按当前读取方能力选择其中一条；非视觉模型没有可用文本视图时回退为仅摘要，
 * 绝不把图像帧交给看不见的读取方。
 *
 * 预检（preflight）在压缩期只扫描一次：同时给出视图线路、注入内容与视图口径的
 * token 账目，压缩卡节省量与逐轮上下文指标共用同一份账目，避免多处重算口径分叉。
 */

import type { IdeSnapcompactBlock } from '../../../ai/tools/ide/protocol';
// info 默认文本 token 估算委托共享核心，避免视图账目与压缩侧 CJK 口径分叉
import { estimateTextTokens } from '../../../../../shared/ai/tokenCore';

/** 读取方视图选择入参 */
export interface SnapcompactReaderViewInput {
  /** 当前读取方是否支持图片输入 */
  supportsVision: boolean;
  /** 图像线内容块（历史行为） */
  blocks: readonly IdeSnapcompactBlock[];
  /** 文本线内容块（无图像输入读取方） */
  textBlocks?: readonly IdeSnapcompactBlock[];
  /** 文本线摘要（模板重渲染，去掉帧图例） */
  textSummary?: string;
}

/** 读取方视图选择结果 */
export interface SnapcompactReaderView {
  /** 注入历史的内容块 */
  blocks: IdeSnapcompactBlock[];
  /** 替换摘要文本的视图摘要（缺省表示沿用规范摘要） */
  summary?: string;
}

/** 归档视图线路 */
export type SnapcompactViewKind = 'image' | 'text';

/** 视图预检入参 */
export interface SnapcompactReaderViewPreflightInput extends SnapcompactReaderViewInput {
  /** 归档图片 token 估算（归档侧计量；缺省按 0 计） */
  estimatedImageTokens?: number;
  /** 文本 token 估算函数（缺省按字符数 / 4 粗略估算） */
  countTokens?: (text: string) => number;
}

/** 视图预检结果 */
export interface SnapcompactReaderViewPreflight {
  /** 选中线路 */
  viewKind: SnapcompactViewKind;
  /** 注入内容与可选摘要 */
  view: SnapcompactReaderView;
  /** 图像帧数（仅图像线计入） */
  imageFrameCount: number;
  /** 文本块数 */
  textBlockCount: number;
  /** 视图口径图片 token（文本线恒为 0） */
  estimatedImageTokens: number;
  /** 视图口径摘要 token（沿用规范摘要时为 0） */
  summaryTokens: number;
  /** 视图口径注入内容 token（摘要 + 文本块 + 图片） */
  injectedTokens: number;
  /** 注入后是否仍有可读内容（内容块或摘要至少一项） */
  readable: boolean;
}

/** 默认文本 token 估算：共享 CJK 加权口径（视图账目只用于相对比较） */
function defaultCountTokens(text: string): number {
  return estimateTextTokens(text);
}

/** 统计内容块中的文本 token 合计（图片块不计入文本口径） */
function sumTextBlockTokens(
  blocks: readonly IdeSnapcompactBlock[],
  countTokens: (text: string) => number,
): number {
  let total = 0;
  for (const block of blocks) {
    if (block.type === 'text') {
      total += Math.max(0, countTokens(block.text));
    }
  }
  return total;
}

/**
 * 按读取方能力选择视图：
 * - 视觉模型：图像线（帧 + 规范摘要）；
 * - 非视觉模型：文本线（文本块 + 文本视图摘要），无文本块时仅保留文本摘要；
 * - 文本视图完全缺失时回退规范摘要（仍不注入图像帧）。
 * @param input 读取方能力与两套视图
 * @returns 可直接注入历史的内容块与可选摘要
 */
export function selectSnapcompactReaderView(
  input: SnapcompactReaderViewInput,
): SnapcompactReaderView {
  if (input.supportsVision) {
    return { blocks: [...input.blocks] };
  }
  const textBlocks = input.textBlocks ?? [];
  return {
    blocks: [...textBlocks],
    ...(input.textSummary ? { summary: input.textSummary } : {}),
  };
}

/**
 * 压缩期一次扫描的视图预检
 *
 * 同一次调用内完成视图选择与账目计算，调用方不得再自行重算视图导致账目分叉。
 *
 * @param input 读取方能力、两套视图与图片 token 估算
 * @returns 视图、线路与视图口径账目
 */
export function preflightSnapcompactReaderView(
  input: SnapcompactReaderViewPreflightInput,
): SnapcompactReaderViewPreflight {
  const view = selectSnapcompactReaderView(input);
  const viewKind: SnapcompactViewKind = input.supportsVision ? 'image' : 'text';
  const countTokens = input.countTokens ?? defaultCountTokens;
  const imageFrameCount =
    viewKind === 'image'
      ? view.blocks.filter((block) => block.type === 'image').length
      : 0;
  const textBlockCount = view.blocks.filter((block) => block.type === 'text').length;
  const estimatedImageTokens =
    viewKind === 'image' ? Math.max(0, input.estimatedImageTokens ?? 0) : 0;
  const summaryTokens = view.summary
    ? Math.max(0, countTokens(view.summary))
    : 0;
  const injectedTokens =
    summaryTokens + sumTextBlockTokens(view.blocks, countTokens) + estimatedImageTokens;
  return {
    viewKind,
    view,
    imageFrameCount,
    textBlockCount,
    estimatedImageTokens,
    summaryTokens,
    injectedTokens,
    readable: view.blocks.length > 0 || Boolean(view.summary),
  };
}

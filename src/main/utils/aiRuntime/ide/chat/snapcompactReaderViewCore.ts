/**
 * snapcompactReaderViewCore — snapcompact 按读取方视图选择（纯函数，无 IO）
 *
 * 归档同时产出两类视图：
 * - 图像线：归档帧（视觉模型读取）；
 * - 文本线：归档文本替代帧（非视觉模型读取）。
 * 本模块按当前读取方能力选择其中一条；非视觉模型没有可用文本视图时回退为仅摘要，
 * 绝不把图像帧交给看不见的读取方。
 */

import type { IdeSnapcompactBlock } from '../../../ai/tools/ide/protocol';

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

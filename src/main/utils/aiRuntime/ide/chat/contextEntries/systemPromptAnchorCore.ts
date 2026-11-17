/**
 * systemPromptAnchorCore — 同轮重试的 system 前缀冻结核（无 IO）。
 *
 * 口径：自动重试/回退重入同一轮时，system 的静态前缀必须与首次尝试逐字节一致，
 * 否则提供方前缀缓存从变化处全部失效。锚点冻结基座布局、规则/技能稳定追加段与
 * 预算输入，重入轮只允许动态尾（工具段、轮次上下文）变化。
 */

import type { IdePromptBlock } from '../ideSystemPromptBlocksCore';

/** 基座 system 布局（静态段 + 项目段 + 分块序列） */
export interface SystemPromptBaseLayout {
  /** 静态段文本 */
  staticText: string;
  /** 项目段文本 */
  projectText: string;
  /** 分块序列 */
  blocks: readonly IdePromptBlock[];
}

/** system 前缀锚点（首次尝试冻结；重入轮原样复用） */
export interface SystemPromptPrefixAnchor {
  /** 基座静态段文本 */
  baseStaticText: string;
  /** 基座项目段文本 */
  baseProjectText: string;
  /** 基座分块序列（复制后冻结） */
  baseBlocks: IdePromptBlock[];
  /** 规则/技能/xd 稳定追加段 */
  stableAppend: string;
  /** 预算输入：上下文窗口（缺省不设） */
  contextWindowTokens?: number;
  /** 预算输入：输出上限（缺省不设） */
  maxOutputTokens?: number;
}

/** 锚点创建入参 */
export interface CreateSystemPromptPrefixAnchorInput {
  /** 基座布局 */
  base: SystemPromptBaseLayout;
  /** 规则/技能/xd 稳定追加段 */
  stableAppend: string;
  /** 预算输入：上下文窗口 */
  contextWindowTokens?: number;
  /** 预算输入：输出上限 */
  maxOutputTokens?: number;
}

/**
 * 冻结一份 system 前缀锚点（分块逐项复制，防后续就地改写污染锚点）。
 * @param input 基座布局、稳定追加段与预算输入
 * @returns 可跨重入复用的锚点
 */
export function createSystemPromptPrefixAnchor(
  input: CreateSystemPromptPrefixAnchorInput,
): SystemPromptPrefixAnchor {
  return {
    baseStaticText: input.base.staticText,
    baseProjectText: input.base.projectText,
    baseBlocks: input.base.blocks.map((block) => ({ ...block })),
    stableAppend: input.stableAppend,
    ...(input.contextWindowTokens !== undefined
      ? { contextWindowTokens: input.contextWindowTokens }
      : {}),
    ...(input.maxOutputTokens !== undefined ? { maxOutputTokens: input.maxOutputTokens } : {}),
  };
}

/**
 * 选择本轮生效锚点：存在锚点时永远优先（自动重入），否则使用首次尝试的新鲜锚点。
 * @param fresh 本次尝试新算的锚点
 * @param anchor 同一轮首次尝试冻结的锚点
 * @returns 生效锚点
 */
export function resolveSystemPromptPrefixAnchor(
  fresh: SystemPromptPrefixAnchor,
  anchor?: SystemPromptPrefixAnchor,
): SystemPromptPrefixAnchor {
  return anchor ?? fresh;
}

/**
 * 还原锚点中的基座布局（分块复制，调用方后续裁剪不回写锚点）。
 * @param anchor 冻结锚点
 * @returns 基座布局
 */
export function readAnchoredBaseLayout(anchor: SystemPromptPrefixAnchor): SystemPromptBaseLayout {
  return {
    staticText: anchor.baseStaticText,
    projectText: anchor.baseProjectText,
    blocks: anchor.baseBlocks.map((block) => ({ ...block })),
  };
}

/**
 * 判定两份锚点是否逐字节一致（文本/稳定追加/预算/分块序列全部相等）。
 * @param left 锚点 A
 * @param right 锚点 B
 * @returns 是否一致
 */
export function isSameSystemPromptPrefixAnchor(
  left: SystemPromptPrefixAnchor,
  right: SystemPromptPrefixAnchor,
): boolean {
  if (
    left.baseStaticText !== right.baseStaticText ||
    left.baseProjectText !== right.baseProjectText ||
    left.stableAppend !== right.stableAppend ||
    left.contextWindowTokens !== right.contextWindowTokens ||
    left.maxOutputTokens !== right.maxOutputTokens ||
    left.baseBlocks.length !== right.baseBlocks.length
  ) {
    return false;
  }
  return left.baseBlocks.every((block, index) => {
    const other = right.baseBlocks[index];
    return (
      block.bucket === other.bucket && block.id === other.id && block.text === other.text
    );
  });
}

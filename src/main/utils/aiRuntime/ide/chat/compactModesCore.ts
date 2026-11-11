/**
 * compactModesCore — 手动 /compact 模式与 focus 参数解析纯核心
 * 零运行时依赖：供命令拦截、压缩发送核与单测共享。
 */

import type { IdeCompactionMethod } from './compactionMethodOrderCore';

/** 手动压缩模式 */
export type CompactMode = 'soft' | 'remote' | 'snapcompact';

/** 单次手动压缩模式定义 */
export interface CompactModeDefinition {
  /** 模式名 */
  name: CompactMode;
  /** 模式说明 */
  description: string;
  /** 本次压缩覆盖的方法顺序 */
  methodOrder: readonly IdeCompactionMethod[];
  /** 是否拒绝 focus 指令（无 LLM 摘要的模式） */
  rejectsFocus?: boolean;
}

/** 手动压缩模式清单 */
export const COMPACT_MODES: readonly CompactModeDefinition[] = [
  {
    name: 'soft',
    description: '使用当前模型生成摘要，跳过服务端压缩',
    methodOrder: ['soft'],
  },
  {
    name: 'remote',
    description: '优先使用服务端原生压缩，失败后回退本地摘要',
    methodOrder: ['remote', 'soft'],
  },
  {
    name: 'snapcompact',
    description: '将历史归档为图片帧，不调用摘要模型',
    methodOrder: ['snapcompact'],
    rejectsFocus: true,
  },
];

/** 解析后的 /compact 参数 */
export interface ParsedCompactArgs {
  /** 手动压缩模式 */
  mode?: CompactMode;
  /** 摘要 focus 指令 */
  instructions?: string;
}

/** 在命令结果中附带实际模式（未指定模式时保持原文） */
export function appendCompactModeReport(text: string, mode?: CompactMode): string {
  return mode ? `${text}（模式：${mode}）` : text;
}

/** 按名称查找手动压缩模式（大小写不敏感） */
export function findCompactMode(name: string): CompactModeDefinition | undefined {
  const normalized = name.trim().toLowerCase();
  return COMPACT_MODES.find((mode) => mode.name === normalized);
}

/**
 * 解析 /compact 参数：
 * 首个词元命中模式时作为 mode，其余文本作为 focus；未命中时整体作为 focus。
 */
export function parseCompactArgs(args: string): ParsedCompactArgs | { error: string } {
  const trimmed = args.trim();
  if (!trimmed) {
    return {};
  }
  const spaceIndex = trimmed.search(/\s/);
  const firstToken = spaceIndex === -1 ? trimmed : trimmed.slice(0, spaceIndex);
  const mode = findCompactMode(firstToken);
  if (!mode) {
    return { instructions: trimmed };
  }
  const focus = spaceIndex === -1 ? '' : trimmed.slice(spaceIndex + 1).trim();
  if (mode.rejectsFocus && focus) {
    return { error: `/compact ${mode.name} 不支持 focus 指令（该模式不生成 LLM 摘要）` };
  }
  return {
    mode: mode.name,
    ...(focus ? { instructions: focus } : {}),
  };
}

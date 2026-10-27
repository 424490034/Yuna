/**
 * wallpaperDomain — 壁纸特性域轮次行为（提示词 + 会话模式门控）。
 *
 * 仅当轮次特性 featureType=wallpaper 时生效；提示词文本与既有壁纸助手正文逐字一致，
 * 工具注册见 ./wallpaper/tools，提示词与工具共用同一判定。
 */

import type { FeatureType } from '../../../nodeServer/server/ideAsync/featureEnvelope';
import type { IdeComposerMode } from './chatModeCore';
import { WALLPAPER_SYSTEM_PROMPT } from './wallpaper/prompts';

/** 壁纸域轮次产物 */
export interface WallpaperDomainTurn {
  /** 注入系统提示词的片段 */
  systemPromptFragment: string;
}

/** 壁纸域轮次决策 */
export interface WallpaperDomainDecision {
  /** 壁纸域轮次产物 */
  turn: WallpaperDomainTurn;
}

/** 壁纸域关闭的会话模式（plan/ask/debug 为只读模式，提示词/工具/上下文全关） */
const WALLPAPER_DOMAIN_DISABLED_MODES: ReadonlySet<string> = new Set(['plan', 'ask', 'debug']);

/**
 * 判定轮次特性是否属于壁纸域
 * 仅 featureType=wallpaper 激活，其余特性一律不生效（不改变既有行为）。
 * @param featureType 轮次特性类型
 */
export function shouldActivateWallpaperDomain(featureType?: FeatureType): boolean {
  return featureType === 'wallpaper';
}

/**
 * 判定是否启用壁纸域（提示词与工具共用）
 * 与终端域同一套判定思路：plan/ask/debug 为只读模式，整域不生效。
 * @param composerMode 本轮会话模式（缺省按 agent 处理）
 */
export function shouldRegisterWallpaperDomain(composerMode?: IdeComposerMode): boolean {
  return !composerMode || !WALLPAPER_DOMAIN_DISABLED_MODES.has(composerMode);
}

/**
 * 构造壁纸域轮次产物
 * @returns 壁纸助手系统提示词片段
 */
export function buildWallpaperDomainTurn(): WallpaperDomainTurn {
  return { systemPromptFragment: WALLPAPER_SYSTEM_PROMPT };
}

/**
 * 解析本轮壁纸域行为（会话模式门控 + 特性判定 + 产物构建）
 * 只读模式或非 wallpaper 特性返回 null；提示词与工具在同一判定下生效。
 * @param params 轮次特性与会话模式
 * @returns 壁纸域决策；不生效返回 null
 */
export function resolveWallpaperDomainTurn(params: {
  featureType?: FeatureType;
  composerMode?: IdeComposerMode;
}): WallpaperDomainDecision | null {
  if (!shouldRegisterWallpaperDomain(params.composerMode)) {
    return null;
  }
  if (!shouldActivateWallpaperDomain(params.featureType)) {
    return null;
  }
  return { turn: buildWallpaperDomainTurn() };
}

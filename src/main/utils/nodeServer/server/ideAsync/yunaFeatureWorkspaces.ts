/**
 * yunaFeatureWorkspaces — 全局工作区下的 AI 抽屉固定工作区
 *
 * 目录约定：<用户主目录>/yuna-ai/<入口名>
 * - edge / terminal / terminal-integration / wallpaper 一一对应四个 AI 抽屉
 * - pet 对应桌宠独立对话工作区（不属于普通工作区任务）
 * - legacy 收纳无法归属到具体抽屉的历史会话（统一保留，不丢失）
 * 所有目录在首次使用时自动创建，路径固定不可切换。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** yuna-ai 目录名（位于用户主目录下） */
export const YUNA_AI_DIR_NAME = 'yuna-ai';

/** 抽屉入口固定工作区名（与渲染层 feature 标识一一对应） */
export const YUNA_AI_FEATURES = [
  'edge',
  'terminal',
  'terminal-integration',
  'wallpaper',
  'pet',
] as const;

/** 抽屉入口类型 */
export type YunaAiFeature = (typeof YUNA_AI_FEATURES)[number];

/** 历史会话收纳目录名 */
export const YUNA_AI_LEGACY_DIR_NAME = 'legacy';

/** 固定工作区映射（主进程与渲染层共享形状） */
export interface YunaAiWorkspaces {
  /** 全局工作区根（<home>/yuna-ai） */
  root: string;
  /** 四个抽屉的固定工作区绝对路径 */
  features: Record<YunaAiFeature, string>;
  /** 历史会话收纳目录绝对路径 */
  legacy: string;
}

/** 进程内缓存：目录存在性检查只需执行一次 */
let cachedWorkspaces: YunaAiWorkspaces | null = null;

/** 判定输入是否为合法抽屉入口 */
export function isYunaAiFeature(value: unknown): value is YunaAiFeature {
  return typeof value === 'string' && (YUNA_AI_FEATURES as readonly string[]).includes(value);
}

/** 计算全局工作区根（用户主目录下的 yuna-ai） */
export function yunaAiRootPath(): string {
  return path.resolve(os.homedir(), YUNA_AI_DIR_NAME);
}

/**
 * 确保 yuna-ai 及四个抽屉工作区目录存在（幂等）
 * @returns 固定工作区映射
 */
export function ensureYunaAiWorkspaces(): YunaAiWorkspaces {
  if (cachedWorkspaces) {
    return cachedWorkspaces;
  }
  const root = yunaAiRootPath();
  const features = Object.fromEntries(
    YUNA_AI_FEATURES.map((feature) => [feature, path.join(root, feature)]),
  ) as Record<YunaAiFeature, string>;
  const legacy = path.join(root, YUNA_AI_LEGACY_DIR_NAME);
  for (const dir of [root, legacy, ...Object.values(features)]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  cachedWorkspaces = { root, features, legacy };
  return cachedWorkspaces;
}

/**
 * 解析指定抽屉的固定工作区（不在白名单内返回 null）
 * @param feature 抽屉入口标识
 */
export function resolveYunaAiFeatureRoot(feature: unknown): string | null {
  if (!isYunaAiFeature(feature)) {
    return null;
  }
  return ensureYunaAiWorkspaces().features[feature];
}

/** 清空进程缓存（仅测试使用） */
export function resetYunaAiWorkspacesCacheForTest(): void {
  cachedWorkspaces = null;
}

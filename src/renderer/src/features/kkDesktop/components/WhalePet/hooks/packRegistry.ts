/**
 * packRegistry — 桌宠渲染层素材包注册表（快照 packs 负载 → 实例动画消费）。
 *
 * 主进程经 pet-desktop:event 快照携带 packs[]（root + 动画清单 + URL 基址），
 * 本模块维护 root → pack 映射并提供按实例 packRoot 的动画名解析与素材 URL 拼装；
 * packRoot 命中内置表（main）或未登记时回落内置动画，保证单实例行为零回退。
 */
import { getAnimationUrl, type AnimationName } from '../consts/animations';
import type { PetAnimations } from '../consts/animationConfig';

/** 快照推送的素材包条目（主进程 PetPackEntry 同构切片） */
export interface PetPackView {
  /** 包根目录名（实例 packRoot 对应值） */
  root: string;
  /** 动画清单（与内置 PetAnimations 同构） */
  config: PetAnimations;
  /** 素材 URL 基址（/pet-asset/<root>） */
  animUrlBase: string;
}

/** root → pack 注册表（快照推送整表刷新） */
let packTable = new Map<string, PetPackView>();

/** 用快照 packs 负载整表刷新注册表 */
export const syncPetPacks = (packs: PetPackView[] | undefined): void => {
  packTable = new Map((packs ?? []).map((pack) => [pack.root, pack]));
};

/** 按实例 packRoot 查 pack（未登记返回 null） */
export const lookupPetPack = (packRoot: string): PetPackView | null => {
  return packTable.get(packRoot) ?? null;
};

/** 已登记 pack root 清单（实例动画消费方遍历用） */
export const listPetPackRoots = (): string[] => Array.from(packTable.keys());

/**
 * pack 清单是否包含指定动画名（待机/点击/分类池/事件池/移动池全量检索）。
 * 用于播放前兜底判定：pack 未收录的动画名回落内置资源表，避免 404 空播。
 */
export const packAnimExists = (config: PetAnimations, name: string): boolean => {
  /** 顶层池全量池 */
  const pools: string[][] = [
    config.idle,
    config.turn,
    config.drag,
    config.clicks,
    config.moves.actions,
    ...config.categories.map((category) => category.items),
    config.events.balance,
    config.events.whisper,
    ...config.events.workStatus,
  ];
  /** 睡觉套并入池（多套睡姿全量检索） */
  for (const set of config.sleep ?? []) {
    pools.push(set.start, set.loop, set.end);
  }
  return pools.some((pool) => pool.includes(name));
};

/**
 * 解析实例动画素材：pack 实例且清单含该动画名时返回 /pet-asset 相对地址，
 * 清单不含该名（防 404 空播）或未登记 pack 时回落内置资源表。
 */
export const resolveInstanceAnimUrl = (packRoot: string, name: AnimationName): string | null => {
  /** 实例所属 pack（未登记或清单不含该名回落内置表） */
  const pack = packTable.get(packRoot);
  if (pack && packAnimExists(pack.config, name)) {
    return `${pack.animUrlBase}/${encodeURIComponent(name)}.webm`;
  }
  return getAnimationUrl(name);
};

/** 按实例 packRoot 取动画清单（pack 实例用包配置，内置实例回落默认清单引用） */
export const resolveInstanceAnimations = (
  packRoot: string,
  fallback: PetAnimations,
): PetAnimations => {
  /** 实例所属 pack（未登记回落传入清单） */
  const pack = packTable.get(packRoot);
  return pack ? pack.config : fallback;
};

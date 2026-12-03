/**
 * packAnimationPools — 按当前素材包清单挑选语义动画池（缺项回落内置 main 池）。
 */
import { DEFAULT_ANIMATIONS, type PetAnimations } from '../consts/animationConfig';

/** 内置待机基底名（随机小剧场池需排除） */
const IDLE_BASE_NAME = '待机呼吸休闲';

/** 取分类池（包未提供该分类或为空时回落 fallback） */
const categoryPool = (
  animations: PetAnimations | null | undefined,
  key: string,
  fallback: string[],
): string[] => {
  const items = animations?.categories.find((category) => category.key === key)?.items ?? [];
  return items.length > 0 ? items : fallback;
};

/** 随机小剧场待机池（排除基底动画） */
export const selectIdleTheaterPool = (animations?: PetAnimations | null): string[] => {
  const fallback = DEFAULT_ANIMATIONS.idle.filter((name) => name !== IDLE_BASE_NAME);
  const pool = (animations?.idle ?? []).filter((name) => name !== IDLE_BASE_NAME);
  return pool.length > 0 ? pool : fallback;
};

/** 单击回应池 */
export const selectClickPool = (animations?: PetAnimations | null): string[] =>
  animations?.clicks && animations.clicks.length > 0 ? animations.clicks : DEFAULT_ANIMATIONS.clicks;

/** 喂食池 */
export const selectFeedPool = (animations?: PetAnimations | null): string[] =>
  categoryPool(
    animations,
    'feed',
    DEFAULT_ANIMATIONS.categories.find((category) => category.key === 'feed')?.items ?? [],
  );

/** 摸头回应池 */
export const selectPatPool = (animations?: PetAnimations | null): string[] =>
  categoryPool(
    animations,
    'pat',
    DEFAULT_ANIMATIONS.categories.find((category) => category.key === 'pat')?.items ?? [],
  );

/** 拖拽悬空动画 */
export const selectDragAnimation = (animations?: PetAnimations | null): string =>
  animations?.drag?.[0] ?? DEFAULT_ANIMATIONS.drag[0] ?? '';

/** 碎碎念演出池 */
export const selectWhisperPool = (animations?: PetAnimations | null): string[] =>
  animations?.events.whisper && animations.events.whisper.length > 0
    ? animations.events.whisper
    : DEFAULT_ANIMATIONS.events.whisper;

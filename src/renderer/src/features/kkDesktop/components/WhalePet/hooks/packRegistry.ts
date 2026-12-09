/**
 * packRegistry — 桌宠渲染层素材包注册表（快照 packs 负载 → 实例动画/人设消费）。
 *
 * 主进程经 pet-desktop:event 快照携带 packs[]（root + 动画清单 + URL 基址 + 人设/贴纸），
 * 本模块维护 root → pack 映射并提供按实例 packRoot 的动画名解析、素材 URL 拼装与人设取用；
 * packRoot 命中内置表（main）或未登记时回落内置动画/默认人设，保证单实例行为零回退。
 */
import { getAnimationUrl, type AnimationName } from '../consts/animations';
import type { PetAnimations, SleepPhrasePools } from '../consts/animationConfig';
import { parseMemeManifest, type PetMemeManifest } from './petChatModel';
import memeManifestRaw from '../../../assets/memes/memes.json';

/** pack 人设扩展（社区包台词层；字段缺失即回落默认层） */
export interface PetPackPersona {
  /** 人设提示词（对话与碎碎念共用） */
  whisperPrompt?: string;
  /** 睡中被扰拒绝台词池（原始条目，消费方按需收窄） */
  sleepRefuseTexts?: unknown[];
  /** 入睡台词池 */
  sleepStartTexts?: unknown[];
  /** 醒来台词池 */
  sleepEndTexts?: unknown[];
  /** 工作状态 6 档台词（每档一个词条组） */
  workStatusTexts?: unknown[];
}

/** pack 动画清单视图（在动画契约上附加人设与贴纸索引，与主进程扫描产物同构） */
export interface PetPackConfigView extends PetAnimations {
  /** 人设扩展（可选；缺省走默认人设） */
  persona?: PetPackPersona;
  /** 表情贴纸索引（名称 → 用途描述；主进程透传原始值，取用时收窄） */
  memes?: Record<string, unknown>;
}

/** 快照推送的素材包条目（主进程 PetPackEntry 同构切片） */
export interface PetPackView {
  /** 包根目录名（实例 packRoot 对应值） */
  root: string;
  /** 动画清单（含人设与贴纸索引） */
  config: PetPackConfigView;
  /** 素材 URL 基址（/pet-asset/<root>） */
  animUrlBase: string;
  /** 表情贴纸 URL 基址（/pet-meme/<root>） */
  memeUrlBase?: string;
  /** 头像 URL 基址（/pet-avatar/<root>；仅存在头像文件时携带） */
  avatarUrlBase?: string;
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
 * 解析实例动画素材：pack 实例且清单含该动画名时返回 /pet-asset 相对地址；
 * 已登记 pack 缺该动画时返回 null（保持当前画面，禁止借用内置皮肤），未登记 root 才回落内置表。
 */
export const resolveInstanceAnimUrl = (packRoot: string, name: AnimationName): string | null => {
  /** 实例所属 pack（已登记但缺该名时不回退内置皮肤） */
  const pack = packTable.get(packRoot);
  if (pack) {
    return packAnimExists(pack.config, name)
      ? `${pack.animUrlBase}/${encodeURIComponent(name)}.webm`
      : null;
  }
  return getAnimationUrl(name);
};

/** 按实例 packRoot 取动画清单（pack 实例用包配置，内置实例回落默认清单引用） */
export const resolveInstanceAnimations = (
  packRoot: string,
  fallback: PetAnimations,
  packs?: PetPackView[],
): PetAnimations => {
  /** 实例所属 pack（未登记回落传入清单） */
  const pack = pickPack(packRoot, packs);
  return pack ? pack.config : fallback;
};

/** 按 root 在快照列表中取 pack（未传列表时回落模块注册表） */
const pickPack = (packRoot: string, packs?: PetPackView[]): PetPackView | null => {
  if (!packs) {
    return packTable.get(packRoot) ?? null;
  }
  return packs.find((pack) => pack.root === packRoot) ?? null;
};

/** 按实例 packRoot 取人设提示词（未登记或包内缺省返回空串，调用方自行回落默认） */
export const resolvePackPersonaPrompt = (packRoot: string, packs?: PetPackView[]): string => {
  /** 包内人设提示词（人设位于 config 内，与主进程扫描产物同构） */
  const prompt = pickPack(packRoot, packs)?.config?.persona?.whisperPrompt;
  return typeof prompt === 'string' ? prompt.trim() : '';
};

/** 收窄为字符串池（非字符串条目剔除；空池返回空数组） */
const toStringPool = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : [];

/**
 * 按实例 packRoot 组装 pack 层睡觉台词覆盖池（三层覆盖的第二层）。
 *
 * 映射：入睡段取 sleepStartTexts → sleepEnter、醒来段取 sleepEndTexts → sleepWake、
 * 被扰拒绝取 sleepRefuseTexts → disturbed；三者均空时返回 null（调用方回落默认层）。
 */
export const resolvePackSleepPhrases = (
  packRoot: string,
  packs?: PetPackView[],
): SleepPhrasePools | null => {
  /** 包内人设（未登记即无 pack 层） */
  const persona = pickPack(packRoot, packs)?.config?.persona;
  if (!persona) {
    return null;
  }
  /** 入睡/醒来台词池 */
  const sleepEnter = toStringPool(persona.sleepStartTexts);
  const sleepWake = toStringPool(persona.sleepEndTexts);
  /** 被扰拒绝台词池 */
  const disturbed = toStringPool(persona.sleepRefuseTexts);
  if (sleepEnter.length === 0 && sleepWake.length === 0 && disturbed.length === 0) {
    return null;
  }
  return {
    ...(sleepEnter.length > 0 ? { sleepEnter } : {}),
    ...(sleepWake.length > 0 ? { sleepWake } : {}),
    ...(disturbed.length > 0 ? { disturbed } : {}),
  };
};

/**
 * 按实例 packRoot 取工作状态台词（6 档词条组；非数组条目剔除，缺档返回空数组）。
 * 每档可为一组词条（随机取一）。
 */
export const resolvePackWorkStatusTexts = (
  packRoot: string,
  packs?: PetPackView[],
): string[][] => {
  /** 原始台词条目 */
  const raw = pickPack(packRoot, packs)?.config?.persona?.workStatusTexts;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((tier) => toStringPool(tier))
    .filter((tier) => tier.length > 0);
};

/** 按实例 packRoot 取表情贴纸索引（名称 → 用途描述；未登记返回空对象） */
export const resolvePackMemes = (
  packRoot: string,
  packs?: PetPackView[],
): Record<string, string> => {
  /** 包内贴纸索引原始值 */
  const raw = pickPack(packRoot, packs)?.config?.memes;
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  /** 仅保留字符串描述条目 */
  const out: Record<string, string> = {};
  for (const [name, description] of Object.entries(raw)) {
    if (typeof description === 'string') {
      out[name] = description;
    }
  }
  return out;
};

/** 按实例 packRoot 取头像 URL（包内无头像文件返回 null，调用方回落内置头像） */
export const resolvePackAvatarUrl = (
  packRoot: string,
  packs?: PetPackView[],
): string | null => {
  /** 实例所属 pack（未登记即无头像） */
  const pack = pickPack(packRoot, packs);
  return pack?.avatarUrlBase ?? null;
};

/** 按实例 packRoot 取贴纸图片 URL（/pet-meme/<root>/<名称>.png；包内无该贴纸返回 null） */
export const resolvePackMemeUrl = (
  packRoot: string,
  name: string,
  packs?: PetPackView[],
): string | null => {
  /** 实例所属 pack（未登记即无贴纸） */
  const pack = pickPack(packRoot, packs);
  /** 包内贴纸索引 */
  const memes = pack?.config?.memes;
  if (!pack || !name || !memes || !(name in memes)) {
    return null;
  }
  return `/pet-meme/${packRoot}/${encodeURIComponent(name)}.png`;
};

/** 静态内置表情清单（pack 无 memes 时的默认池） */
const STATIC_MEME_MANIFEST = parseMemeManifest(memeManifestRaw);

/** 静态内置表情名称集合（图片 URL 兜底判定） */
const STATIC_MEME_NAMES = new Set(STATIC_MEME_MANIFEST.entries.map((entry) => entry.name));

/** 解析表情候选清单：pack 条目有 memes 优先，否则回落到内置清单 */
export const resolveMemeManifest = (
  packMemes?: Record<string, string> | null,
): PetMemeManifest => {
  const packIndex = packMemes ?? {};
  return Object.keys(packIndex).length > 0 ? parseMemeManifest(packIndex) : STATIC_MEME_MANIFEST;
};

/** 按实例 packRoot 取表情图片 URL：包内贴纸优先，否则回落到内置 main 贴纸；都无返回 null */
export const resolveMemeImageUrl = (
  packRoot: string,
  name: string,
  packs?: PetPackView[],
): string | null => {
  const packUrl = resolvePackMemeUrl(packRoot, name, packs);
  if (packUrl) {
    return packUrl;
  }
  return STATIC_MEME_NAMES.has(name) ? `/pet-meme/main/${encodeURIComponent(name)}.png` : null;
};

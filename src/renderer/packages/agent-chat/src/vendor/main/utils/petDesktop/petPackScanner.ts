/**
 * petPackScanner — 桌宠皮肤包扫描（内置目录 + userData 双轨）
 *
 * 约定：每个 pack 由同前缀的 `<root>-config.json` + `<root>-animation/` 目录组成；
 * 扫描出合法 pack 后登记 root → 动画目录映射，供静态素材路由与 URL 解析消费。
 * 本模块保持纯文件系统逻辑，不依赖 electron。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 单实例移动默认参数（与渲染层动画配置契约一致） */
export interface PetMoveDefault {
  minDist: number;
  maxDist: number;
  margin: number;
  leadSec: number;
  tailSec: number;
}

/** 分类动画组（key + 可选镜像开关 + 动画名列表） */
export interface PetCategory {
  key: string;
  noMirror?: boolean;
  items: string[];
}

/** 事件动画组（balance 6 档 / whisper 3 段 / workStatus 6 档） */
export interface PetEvents {
  balance: string[];
  whisper: string[];
  workStatus: string[][];
}

/** 睡眠动画组（入睡 / 循环 / 醒来） */
export interface PetSleepGroup {
  start: string[];
  loop: string[];
  end: string[];
}

/** pack 人设扩展（社区包台词层；字段存在即透传，消费方自行容错） */
export interface PackPersona {
  /** 碎碎念人设提示词 */
  whisperPrompt?: string;
  /** 睡中被扰拒绝台词池 */
  sleepRefuseTexts?: unknown[];
  /** 入睡台词池 */
  sleepStartTexts?: unknown[];
  /** 醒来台词池 */
  sleepEndTexts?: unknown[];
  /** 工作状态 6 档台词 */
  workStatusTexts?: unknown[];
}

/** pack 配置中的实例条目：字符串 id 或完整实例对象（社区包为对象形态） */
export type PackPetItem = string | { id: string };

/** pack 配置：与 renderer consts/animationConfig.ts 的 PetAnimations 契约一致，额外携带 pets[] 实例条目 */
export interface PackConfig {
  idle: string[];
  turn: string[];
  drag: string[];
  clicks: string[];
  moves: { default: PetMoveDefault; actions: string[] };
  categories: PetCategory[];
  events: PetEvents;
  sleep?: PetSleepGroup[];
  /** 实例条目（字符串 id 或 `{ id, ... }` 实例对象两种形态均合法） */
  pets: PackPetItem[];
  /** 人设扩展（社区包适配层写入；可选透传） */
  persona?: PackPersona;
  /** 表情贴纸索引（名称 → 用途描述；可选透传） */
  memes?: Record<string, string>;
}

/** 扫描产物条目 */
export interface PetPackEntry {
  root: string;
  config: PackConfig;
  animUrlBase: string;
  /** 表情贴纸 URL 基址（/pet-meme/<root>；无 memes 目录时以该约定地址取图 404） */
  memeUrlBase: string;
  /** 头像 URL 基址（/pet-avatar/<root>；仅存在 `<root>-avatar.png` 时携带） */
  avatarUrlBase?: string;
}

/** 扫描失败条目（root + 失败原因码） */
export interface PetPackError {
  root: string;
  error: string;
}

/** 扫描结果（合法 pack + 显式报错列表） */
export interface PetPackScanResult {
  packs: PetPackEntry[];
  errors: PetPackError[];
}

/** 主宠物保留实例 id（内置主宠物实例 id 为 'main'） */
const RESERVED_INSTANCE_IDS = ['main'];

/** root → 动画目录绝对路径 注册表（每次扫描刷新，素材解析消费） */
const animDirRegistry = new Map<string, string>();

/** root → 表情贴纸目录绝对路径 注册表（存在 `<root>-memes/` 才登记；贴纸静态路由消费） */
const memeDirRegistry = new Map<string, string>();

/** root → 头像文件绝对路径 注册表（存在 `<root>-avatar.png` 才登记；头像静态路由消费） */
const avatarFileRegistry = new Map<string, string>();

/** 校验配置是否满足 PackConfig 最低结构（关键字段存在且类型正确） */
function isValidPackConfig(value: unknown): value is PackConfig {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const rec = value as Record<string, unknown>;
  const isStrArr = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((item) => typeof item === 'string');
  if (!isStrArr(rec.idle) || !isStrArr(rec.turn) || !isStrArr(rec.drag) || !isStrArr(rec.clicks)) {
    return false;
  }
  const moves = rec.moves as Record<string, unknown> | undefined;
  const defaultMoves = moves?.default as Record<string, unknown> | undefined;
  if (!moves || !defaultMoves || !isStrArr(moves.actions)) {
    return false;
  }
  const numKeys = ['minDist', 'maxDist', 'margin', 'leadSec', 'tailSec'] as const;
  const numsOk = numKeys.every((key) => typeof defaultMoves[key] === 'number');
  if (!numsOk || !Array.isArray(rec.categories) || typeof rec.events !== 'object' || rec.events === null) {
    return false;
  }
  const events = rec.events as Record<string, unknown>;
  // info workStatus 兼容一维（社区原始）与二维（适配后六档）两种形状
  const isWorkStatusOk =
    Array.isArray(events.workStatus) &&
    events.workStatus.every(
      (tier) => typeof tier === 'string' || (Array.isArray(tier) && tier.every((name) => typeof name === 'string')),
    );
  // info pets 兼容字符串 id 与 `{ id }` 实例对象两种形态（社区包为对象形态）
  const isPetItemOk = (item: unknown): boolean => {
    if (typeof item === 'string') {
      return item.length > 0;
    }
    return typeof item === 'object' && item !== null && typeof (item as { id?: unknown }).id === 'string'
      && (item as { id: string }).id.length > 0;
  };
  return isStrArr(events.balance) && isStrArr(events.whisper) && isWorkStatusOk
    && Array.isArray(rec.pets) && rec.pets.every(isPetItemOk);
}

/** 清洗文件名：仅允许单段文件名（拒绝路径分隔符与穿越） */
function isSafeFileName(file: string): boolean {
  return file.length > 0 && file !== '.' && file !== '..'
    && !file.includes('/') && !file.includes('\\') && !file.includes('..');
}

/** 扫描单个基准目录：配对合法 pack 收集，失败收进 errors */
function scanBaseDir(baseDir: string, takenIds: Set<string>, result: PetPackScanResult): void {
  // info 目录不存在直接视为无包（内置目录缺失是合法情形）
  if (!fs.existsSync(baseDir) || !fs.statSync(baseDir).isDirectory()) {
    return;
  }
  // info 内置 main 表情插图目录（assets/pet/main-memes）：注册为 main 根，供 /pet-meme/main/* 路由取图
  const mainMemesDir = path.join(baseDir, 'main-memes');
  if (fs.existsSync(mainMemesDir) && fs.statSync(mainMemesDir).isDirectory()) {
    memeDirRegistry.set('main', mainMemesDir);
  }
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const match = /^(.+)-animation$/.exec(entry.name);
    if (!match || !entry.isDirectory()) {
      continue;
    }
    // info root 取动画目录的同前缀名，config 文件按同前缀配对
    const root = match[1];
    const configPath = path.join(baseDir, `${root}-config.json`);
    const animDir = path.join(baseDir, entry.name);
    if (!fs.existsSync(configPath)) {
      result.errors.push({ root, error: 'config-missing' });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch {
      result.errors.push({ root, error: 'invalid-json' });
      continue;
    }
    if (!isValidPackConfig(parsed)) {
      result.errors.push({ root, error: 'invalid-config' });
      continue;
    }
    // info 提取实例 id 清单（字符串 id 或对象形态取 id 字段）
    const petIds = parsed.pets
      .map((item) => (typeof item === 'string' ? item : item.id))
      .filter((id) => id.length > 0);
    // info 实例 id 全局唯一：撞保留 id / 已登记 id / 同名 root 均跳过
    const conflict = petIds.some(
      (id) => RESERVED_INSTANCE_IDS.includes(id) || takenIds.has(id),
    );
    if (conflict || animDirRegistry.has(root)) {
      result.errors.push({ root, error: conflict ? 'id-conflict' : 'root-conflict' });
      continue;
    }
    // info 登记实例 id，供后续 pack 冲突校验
    for (const id of petIds) {
      takenIds.add(id);
    }
    animDirRegistry.set(root, animDir);
    // info 表情贴纸目录可选：存在才登记（贴纸静态路由与渲染层取图消费）
    const memeDir = path.join(baseDir, `${root}-memes`);
    if (fs.existsSync(memeDir) && fs.statSync(memeDir).isDirectory()) {
      memeDirRegistry.set(root, memeDir);
    }
    // info 头像文件（`<root>-avatar.png`）存在才登记；面板按 /pet-avatar/<root> 取图
    const avatarFile = path.join(baseDir, `${root}-avatar.png`);
    const hasAvatarFile = fs.existsSync(avatarFile) && fs.statSync(avatarFile).isFile();
    if (hasAvatarFile) {
      avatarFileRegistry.set(root, avatarFile);
    }
    result.packs.push({
      root,
      config: parsed,
      animUrlBase: `/pet-asset/${root}`,
      memeUrlBase: `/pet-meme/${root}`,
      ...(hasAvatarFile ? { avatarUrlBase: `/pet-avatar/${root}` } : {}),
    });
  }
  // info 第二遍：孤立 config 文件（缺 -animation/ 目录）显式报错
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const cfgMatch = /^(.+)-config\.json$/.exec(entry.name);
    if (!cfgMatch || !entry.isFile()) {
      continue;
    }
    const root = cfgMatch[1];
    if (!fs.existsSync(path.join(baseDir, `${root}-animation`))) {
      result.errors.push({ root, error: 'anim-dir-missing' });
    }
  }
}

/** 扫描双轨 pack：内置目录优先（其实例 id / root 占位优先），随后 userData */
export function scanPetPacks(userDataRoot: string, builtinRoot: string): PetPackScanResult {
  animDirRegistry.clear();
  memeDirRegistry.clear();
  avatarFileRegistry.clear();
  const result: PetPackScanResult = { packs: [], errors: [] };
  const takenIds = new Set<string>();
  scanBaseDir(builtinRoot, takenIds, result);
  scanBaseDir(userDataRoot, takenIds, result);
  return result;
}

/** root 已登记且文件名合法时，返回动画目录内目标文件的绝对路径（不存在返回 null） */
export function resolveAssetFilePath(root: string, file: string): string | null {
  const animDir = animDirRegistry.get(root);
  if (!animDir || !isSafeFileName(file)) {
    return null;
  }
  const filePath = path.join(animDir, file);
  // info 存在性校验兜底穿越防护，非普通文件一律拒绝
  try {
    if (!fs.statSync(filePath).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return filePath;
}

/** 解析素材 URL：严格按 root 目录查，查不到返回 null，绝不回落其他 root */
export function resolveAssetUrl(root: string, file: string): string | null {
  const filePath = resolveAssetFilePath(root, file);
  return filePath === null ? null : `/pet-asset/${root}/${file}`;
}

/** 表情贴纸目录是否已登记（贴纸静态路由放行判定） */
export function hasMemeDir(root: string): boolean {
  return memeDirRegistry.has(root);
}

/** 头像文件是否已登记（头像静态路由放行判定） */
export function hasAvatar(root: string): boolean {
  return avatarFileRegistry.has(root);
}

/** root 已登记头像时返回头像文件绝对路径（不存在返回 null） */
export function resolveAvatarFilePath(root: string): string | null {
  const filePath = avatarFileRegistry.get(root);
  if (!filePath) {
    return null;
  }
  try {
    return fs.statSync(filePath).isFile() ? filePath : null;
  } catch {
    return null;
  }
}

/** root 已登记且文件名合法时，返回贴纸目录内目标文件的绝对路径（不存在返回 null） */
export function resolveMemeFilePath(root: string, file: string): string | null {
  const memeDir = memeDirRegistry.get(root);
  if (!memeDir || !isSafeFileName(file)) {
    return null;
  }
  const filePath = path.join(memeDir, file);
  // info 存在性校验兜底穿越防护，非普通文件一律拒绝
  try {
    if (!fs.statSync(filePath).isFile()) {
      return null;
    }
  } catch {
    return null;
  }
  return filePath;
}

/**
 * petPackMarket — 桌宠素材包市场（内置清单 + 下载中心下载 + SHA-512 校验 + tar 解压）
 *
 * 口径：
 * - 清单内置（当前为 AI 姐妹系列 4 分包共 16 位），下载走下载中心 aria2 通道
 *   （aria2DownloadToFile 多镜像顺序尝试 + 下载中心来源徽标 + 进度回传）；
 * - tgz 先落缓存目录，SHA-512 全量比对通过后按白名单路径原子解压到 userData/pet，
 *   与内置 config/avatar 合成完整 pack，重扫描即热生效；
 * - 安装合并保留用户已改的实例偏好（size/position/开关等），社区 config 差异经
 *   normalizeCommunityConfig 适配为我们 PackConfig 契约。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';

import { app } from 'electron';

import { aria2DownloadToFile, type Aria2DownloadProgress } from '../aiRuntime/downloadCenter/aria2Download';
import { createDownloadGroup } from '../aiRuntime/downloadCenter/downloadGroup';
import { resolvePetMarketAssetsRoot } from './petAssetPaths';

/** gunzip 异步化 */
const gunzipAsync = promisify(gunzip);

/** 素材包市场清单条目 */
export interface PetPackMarketItem {
  /** 分包标识（安装入参） */
  id: string;
  /** 展示名 */
  label: string;
  /** 描述 */
  description: string;
  /** npm 分包名 */
  pkg: string;
  /** 分包版本 */
  version: string;
  /** 下载镜像列表（顺序尝试） */
  urls: readonly string[];
  /** tgz SHA-512（hex） */
  sha512Hex: string;
  /** 包含的宠物 id 列表 */
  pets: readonly string[];
  /** 各宠物展示名（id → 名称） */
  petLabels: Readonly<Record<string, string>>;
  /** 头像相对资源路径（渲染层经 /pet-asset 或静态路由取用；此处为 assets 相对路径） */
  avatars: Readonly<Record<string, string>>;
}

/** 安装进度 */
export interface PetPackInstallProgress {
  /** 阶段（downloading/verifying/extracting/done） */
  stage: 'downloading' | 'verifying' | 'extracting' | 'done';
  /** 百分比 0-100（downloading 阶段有效） */
  percent?: number;
  /** 本次新装宠物 id（done 阶段成功时存在） */
  installedPets?: string[];
  /** 失败原因（done 阶段失败时存在） */
  error?: string;
}

/** 内置清单：AI 姐妹 16 位姐妹 4 分包 */
const MARKET_CATALOG: readonly PetPackMarketItem[] = [
  {
    id: 'ai-sisters-pack-1',
    label: 'AI 姐妹 · 第一弹（经典主力）',
    description: 'Gemini酱 / Kimi酱 / GPT龙娘 / Claude酱 · 4 位 × 17 段 24fps 动画',
    pkg: '@linyucion/dsh-pet-ai-sisters-pack-1',
    version: '1.0.0',
    urls: [
      'https://registry.npmmirror.com/@linyucion/dsh-pet-ai-sisters-pack-1/-/dsh-pet-ai-sisters-pack-1-1.0.0.tgz',
      'https://registry.npmjs.org/@linyucion/dsh-pet-ai-sisters-pack-1/-/dsh-pet-ai-sisters-pack-1-1.0.0.tgz',
    ],
    sha512Hex: 'c74b6c824b4988f3991d7c449652b6c9afb8726923bdd4b0d29d9ed313c0b32b4ea7c3c34e6698cbbc903ea38c87065e049f0f8b89f9cc550f021a973e825824',
    pets: ['gemini', 'kimi', 'chatgpt', 'claude'],
    petLabels: {
      gemini: 'Gemini酱',
      kimi: 'Kimi酱',
      chatgpt: 'GPT龙娘',
      claude: 'Claude酱',
    },
    avatars: {
      gemini: 'pet-packs/ai-sisters/gemini-avatar.png',
      kimi: 'pet-packs/ai-sisters/kimi-avatar.png',
      chatgpt: 'pet-packs/ai-sisters/chatgpt-avatar.png',
      claude: 'pet-packs/ai-sisters/claude-avatar.png',
    },
  },
  {
    id: 'ai-sisters-pack-2',
    label: 'AI 姐妹 · 第一弹（扩展组）',
    description: 'Grok酱 / 千问酱 / GLM酱 / 豆包酱 · 4 位 × 17 段 24fps 动画',
    pkg: '@linyucion/dsh-pet-ai-sisters-pack-2',
    version: '1.0.0',
    urls: [
      'https://registry.npmmirror.com/@linyucion/dsh-pet-ai-sisters-pack-2/-/dsh-pet-ai-sisters-pack-2-1.0.0.tgz',
      'https://registry.npmjs.org/@linyucion/dsh-pet-ai-sisters-pack-2/-/dsh-pet-ai-sisters-pack-2-1.0.0.tgz',
    ],
    sha512Hex: '3113432b30ab343a2cdba3fb36ad67707c881392f7ce65d82b008f185bda8345fc5d870ad02230eede3177b867d9ab9fe2968e19c2ac7797e61b2206717e1f19',
    pets: ['grok', 'qwen', 'glm', 'doubao'],
    petLabels: {
      grok: 'Grok酱',
      qwen: '千问酱',
      glm: 'GLM酱',
      doubao: '豆包酱',
    },
    avatars: {
      grok: 'pet-packs/ai-sisters/grok-avatar.png',
      qwen: 'pet-packs/ai-sisters/qwen-avatar.png',
      glm: 'pet-packs/ai-sisters/glm-avatar.png',
      doubao: 'pet-packs/ai-sisters/doubao-avatar.png',
    },
  },
  {
    id: 'ai-sisters-pack-3',
    label: 'AI 姐妹 · 第二弹（Claude 家族）',
    description: '克劳德鱼 / Opus大小姐 / QwQ酱 / 元宝酱 · 4 位 × 17 段 24fps 动画',
    pkg: '@linyucion/dsh-pet-ai-sisters-pack-3',
    version: '1.0.0',
    urls: [
      'https://registry.npmmirror.com/@linyucion/dsh-pet-ai-sisters-pack-3/-/dsh-pet-ai-sisters-pack-3-1.0.0.tgz',
      'https://registry.npmjs.org/@linyucion/dsh-pet-ai-sisters-pack-3/-/dsh-pet-ai-sisters-pack-3-1.0.0.tgz',
    ],
    sha512Hex: '808ca5d90d88ec656fcbf44848969999e6ee9437906929ebe0da433dc7933d48cafdc83f055f1a9ac45c1f262cd797abe8e319a394cc6132b3d3229abc5d39f8',
    pets: ['claude-fish', 'claude-opus', 'qwq', 'yuanbao'],
    petLabels: {
      'claude-fish': '克劳德鱼',
      'claude-opus': 'Opus大小姐',
      qwq: 'QwQ酱',
      yuanbao: '元宝酱',
    },
    avatars: {
      'claude-fish': 'pet-packs/ai-sisters/claude-fish-avatar.png',
      'claude-opus': 'pet-packs/ai-sisters/claude-opus-avatar.png',
      qwq: 'pet-packs/ai-sisters/qwq-avatar.png',
      yuanbao: 'pet-packs/ai-sisters/yuanbao-avatar.png',
    },
  },
  {
    id: 'ai-sisters-pack-4',
    label: 'AI 姐妹 · 第二弹（大厂组）',
    description: 'CUDA娘 / Copilot酱 / 海螺酱 / 文心酱 · 4 位 × 17 段 24fps 动画',
    pkg: '@linyucion/dsh-pet-ai-sisters-pack-4',
    version: '1.0.0',
    urls: [
      'https://registry.npmmirror.com/@linyucion/dsh-pet-ai-sisters-pack-4/-/dsh-pet-ai-sisters-pack-4-1.0.0.tgz',
      'https://registry.npmjs.org/@linyucion/dsh-pet-ai-sisters-pack-4/-/dsh-pet-ai-sisters-pack-4-1.0.0.tgz',
    ],
    sha512Hex: 'ca7ea5dd372ee746b96c6e82a2261034ffb3c77870d902b22e0b7e140d75660cbb970ad9bc1e56e4077761d38b489d4b526906afa2def59de5fb3f295ea53b63',
    pets: ['nvidia', 'copilot', 'minimax', 'ernie'],
    petLabels: {
      nvidia: 'CUDA娘',
      copilot: 'Copilot酱',
      minimax: '海螺酱',
      ernie: '文心酱',
    },
    avatars: {
      nvidia: 'pet-packs/ai-sisters/nvidia-avatar.png',
      copilot: 'pet-packs/ai-sisters/copilot-avatar.png',
      minimax: 'pet-packs/ai-sisters/minimax-avatar.png',
      ernie: 'pet-packs/ai-sisters/ernie-avatar.png',
    },
  },
];

/** 安装会话注册表（packId → 取消控制器；进度回传与取消消费） */
const installSessions = new Map<string, AbortController>();

/** 素材包市场清单（只读导出供 RPC list 消费） */
export function listMarketCatalog(): readonly PetPackMarketItem[] {
  return MARKET_CATALOG;
}

/** 用户皮肤包目录（userData/pet，与 petAssets 同口径） */
function userPetRoot(): string {
  return path.join(app.getPath('userData'), 'pet');
}

/** 分包 tgz 缓存目录（userData/pet-packs-cache） */
function packCacheRoot(): string {
  return path.join(app.getPath('userData'), 'pet-packs-cache');
}

/** tar 头部单条目解析结果 */
interface TarEntry {
  /** 条目路径（已剥 package/pet/ 前缀） */
  name: string;
  /** 数据在 tar buffer 中的起止 */
  start: number;
  /** 数据长度 */
  size: number;
}

/** 解析八进制（兼容 base-256 二进制长度编码） */
function parseTarOctal(buf: Buffer, start: number, length: number): number {
  if ((buf[start] & 0x80) !== 0) {
    let value = buf[start] & 0x7f;
    for (let i = start + 1; i < start + length; i += 1) {
      value = value * 256 + buf[i];
    }
    return value;
  }
  let raw = '';
  for (let i = start; i < start + length; i += 1) {
    if (buf[i] === 0) {
      break;
    }
    raw += String.fromCharCode(buf[i]);
  }
  const parsed = parseInt(raw.trim() || '0', 8);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 解析 gunzip 后的 tar buffer 为条目列表（仅取常规文件；长路径/长链接/PAX 头跳过）
 * 白名单：`<petId>-animation/*.webm` 与 `<petId>-memes/*.png`，其余条目忽略（防穿越）
 */
export function parsePackTarBuffer(
  tarBuf: Buffer,
  allowedPets?: ReadonlySet<string>,
): Map<string, TarEntry[]> {
  /** 宠物 id → 条目列表 */
  const byPet = new Map<string, TarEntry[]>();
  /** 路径白名单（剥 package/ 前缀后匹配） */
  const ALLOWED = /^([a-z0-9-]+)-(animation\/[^/]+\.webm|memes\/[^/]+\.png)$/;
  /** 偏移游标 */
  let offset = 0;
  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    /** 八进制大小 */
    const size = parseTarOctal(header, 124, 12);
    /** 条目类型（'0'/'\0'=常规文件，'L'=GNU 长名，'x'/'g'=PAX） */
    const typeFlag = String.fromCharCode(header[156]);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    if (dataEnd > tarBuf.length) {
      throw new Error('tar 数据截断');
    }
    // info 长名/PAX 头：真实路径在其 data 区，本条不收录；
    // info 数据区按 512 字节向上取整后再推进，否则下一条 header 会错位读出天文数字 size（误报截断）
    if (typeFlag === 'L' || typeFlag === 'x' || typeFlag === 'g') {
      offset = Math.ceil(dataEnd / 512) * 512;
      continue;
    }
    /** 常规文件名（NUL 结尾；按字节收集后 UTF-8 解码，中文文件名不乱码） */
    let nameEnd = 0;
    while (nameEnd < 100 && header[nameEnd] !== 0) {
      nameEnd += 1;
    }
    const normalized = header.subarray(0, nameEnd).toString('utf-8').replace(/\\/g, '/');
    const stripped = normalized.startsWith('package/pet/')
      ? normalized.slice('package/pet/'.length)
      : normalized.startsWith('pet/')
        ? normalized.slice('pet/'.length)
        : normalized;
    offset = dataEnd;
    // info tar 条目按 512 边界推进
    offset = Math.ceil(offset / 512) * 512;
    if (typeFlag !== '0' && typeFlag !== '\0') {
      continue;
    }
    const match = ALLOWED.exec(stripped);
    if (!match) {
      continue;
    }
    const petId = match[1];
    if (allowedPets && !allowedPets.has(petId)) {
      continue;
    }
    const list = byPet.get(petId) ?? [];
    list.push({ name: stripped, start: dataStart, size });
    byPet.set(petId, list);
  }
  return byPet;
}

/** 安装单个市场分包（下载→校验→解压→合成→重扫描通知） */
export async function installPack(
  packId: string,
  onProgress?: (progress: PetPackInstallProgress) => void,
): Promise<{ installedPets: string[] }> {
  /** 清单条目 */
  const item = MARKET_CATALOG.find((entry) => entry.id === packId);
  if (!item) {
    throw new Error('素材包不存在');
  }
  /** 并发去重：同分包安装中直接拒绝 */
  if (installSessions.has(packId)) {
    throw new Error('该素材包正在安装中');
  }
  /** 取消控制器 */
  const controller = new AbortController();
  installSessions.set(packId, controller);
  try {
    onProgress?.({ stage: 'downloading', percent: 0 });
    /** 缓存目录与目标 tgz（文件名用分包 id，scoped 包名含斜杠不可作路径段） */
    const cacheDir = packCacheRoot();
    await fsp.mkdir(cacheDir, { recursive: true });
    const dest = path.join(cacheDir, `${item.id}-${item.version}.tgz`);
    // 本次桌宠资源包下载批次
    const group = createDownloadGroup({
      kind: 'pet-pack',
      source: 'ide.pet-pack.market',
      title: '桌宠资源包下载',
    });
    // info 下载走下载中心：npmmirror 与 npmjs 顺序尝试 + 多源回退 + 断点续传
    await aria2DownloadToFile({
      urls: item.urls,
      dest,
      signal: controller.signal,
      source: 'ide.pet-pack.market',
      group,
      onProgress: (progress: Aria2DownloadProgress) => {
        onProgress?.({ stage: 'downloading', percent: progress.percent });
      },
    });
    onProgress?.({ stage: 'verifying' });
    /** tgz 字节与 SHA-512 全量校验 */
    const tgzBuf = await fsp.readFile(dest);
    const actual = createHash('sha512').update(tgzBuf).digest('hex');
    if (actual !== item.sha512Hex.toLowerCase()) {
      await fsp.rm(dest, { force: true });
      throw new Error('素材包校验失败（SHA-512 不匹配），已清理损坏下载');
    }
    onProgress?.({ stage: 'extracting' });
    /** gunzip + tar 解析（仅本分包 pet 白名单） */
    const tarBuf = await gunzipAsync(tgzBuf);
    const byPet = parsePackTarBuffer(tarBuf, new Set(item.pets));
    /** 原子解压到 userData/pet（临时目录 → rename） */
    const petRoot = userPetRoot();
    await fsp.mkdir(petRoot, { recursive: true });
    /** 本次安装的宠物 */
    const installed: string[] = [];
    for (const petId of item.pets) {
      const files = byPet.get(petId) ?? [];
      if (files.length === 0) {
        continue;
      }
      /** 临时目录 */
      const animStage = path.join(petRoot, `.tmp-${petId}-animation-${process.pid}`);
      const memeStage = path.join(petRoot, `.tmp-${petId}-memes-${process.pid}`);
      await fsp.rm(animStage, { recursive: true, force: true });
      await fsp.rm(memeStage, { recursive: true, force: true });
      await fsp.mkdir(animStage, { recursive: true });
      await fsp.mkdir(memeStage, { recursive: true });
      for (const entry of files) {
        const fileName = entry.name.slice(entry.name.indexOf('/') + 1);
        const isAnim = entry.name.includes('-animation/');
        const targetDir = isAnim ? animStage : memeStage;
        await fsp.writeFile(path.join(targetDir, fileName), tarBuf.subarray(entry.start, entry.start + entry.size));
      }
      /** rename 原子替换 */
      await fsp.rm(path.join(petRoot, `${petId}-animation`), { recursive: true, force: true });
      await fsp.rm(path.join(petRoot, `${petId}-memes`), { recursive: true, force: true });
      await fsp.rename(animStage, path.join(petRoot, `${petId}-animation`));
      await fsp.rename(memeStage, path.join(petRoot, `${petId}-memes`));
      // info config/avatar 从内置资源目录合成（保留用户已改实例偏好）
      writePackConfigAndAvatar(petRoot, petId);
      installed.push(petId);
    }
    if (installed.length === 0) {
      throw new Error('素材包内容为空（未包含任何宠物动画）');
    }
    onProgress?.({ stage: 'done', installedPets: installed });
    return { installedPets: installed };
  } finally {
    installSessions.delete(packId);
  }
}

/** 写入 config（社区形状适配为我们契约 + 保留用户偏好）与 avatar 到 userData/pet */
function writePackConfigAndAvatar(petRoot: string, petId: string): void {
  /** 内置资源目录（打包态 resources/assets，开发态 appPath/assets） */
  const assetsRoot = resolvePetMarketAssetsRoot();
  /** 内置 config 原文 */
  const srcConfigPath = path.join(assetsRoot, `${petId}-config.json`);
  /** 头像源 */
  const srcAvatarPath = path.join(assetsRoot, `${petId}-avatar.png`);
  const parsed: unknown = JSON.parse(fs.readFileSync(srcConfigPath, 'utf-8'));
  /** 适配为我们 PackConfig 契约 */
  const normalized = normalizeCommunityConfig(parsed, petId);
  /** 已安装旧 config（保留用户偏好） */
  const dstConfigPath = path.join(petRoot, `${petId}-config.json`);
  if (fs.existsSync(dstConfigPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(dstConfigPath, 'utf-8')) as { pets?: Array<Record<string, unknown>> };
      const prevPet = Array.isArray(prev.pets) ? prev.pets[0] : null;
      const nextPet = Array.isArray(normalized.pets) ? (normalized.pets[0] as unknown as Record<string, unknown>) : null;
      if (prevPet && nextPet && prevPet.id === nextPet.id) {
        for (const key of PRESERVED_USER_KEYS) {
          if (prevPet[key] !== undefined) {
            nextPet[key] = prevPet[key];
          }
        }
      }
    } catch {
      // 旧文件损坏时直接覆盖
    }
  }
  fs.writeFileSync(dstConfigPath, JSON.stringify(normalized, null, 2) + '\n', 'utf-8');
  if (fs.existsSync(srcAvatarPath)) {
    fs.copyFileSync(srcAvatarPath, path.join(petRoot, `${petId}-avatar.png`));
  }
}

/** 安装合并时保留的用户实例偏好字段 */
const PRESERVED_USER_KEYS = [
  'display',
  'size',
  'position',
  'fixedEnabled',
  'whisperEnabled',
  'balanceEnabled',
  'workStatusEnabled',
] as const;

/**
 * 社区 config → 我们 PackConfig 契约适配：
 * - categories: {id,weight,actions} → {key,items}（weight 丢弃）
 * - moves.actions: [{name}] → string[]
 * - events.workStatus: string[] → string[][]（社区一维逐项升为单元素组，保持档位数）
 * - 台词/贴纸字段透传为 persona/memes 扩展
 */
export function normalizeCommunityConfig(raw: unknown, petId: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('config 非对象');
  }
  const rec = raw as Record<string, unknown>;
  /** 动画池（直接透传兼容形状） */
  const animations = (rec.animations ?? rec) as Record<string, unknown>;
  /** categories 形状转换 */
  const rawCategories = Array.isArray(animations.categories) ? animations.categories : [];
  const categories = rawCategories.map((item) => {
    const cat = item as Record<string, unknown>;
    /** 动画名列表（兼容 actions/items 两种键名，仅收字符串） */
    const rawItems = Array.isArray(cat.actions) ? cat.actions : Array.isArray(cat.items) ? cat.items : [];
    const items = rawItems.filter((name): name is string => typeof name === 'string');
    return {
      key: typeof cat.id === 'string' ? cat.id : typeof cat.key === 'string' ? cat.key : '',
      items,
    };
  }).filter((cat) => cat.key.length > 0 && cat.items.length > 0);
  /** moves.actions 形状转换 */
  const moves = (animations.moves ?? {}) as Record<string, unknown>;
  const rawMoveActions = Array.isArray(moves.actions) ? moves.actions : [];
  const moveActions = rawMoveActions
    .map((item) => {
      if (typeof item === 'string') {
        return item;
      }
      /** 对象形态动作名 */
      const name = (item as Record<string, unknown> | null)?.name;
      return typeof name === 'string' ? name : '';
    })
    .filter((name) => name.length > 0);
  /** pets[] 取首个默认实例（id 归一为传入 petId，size 缺省 462） */
  const rawPets = Array.isArray(rec.pets) ? rec.pets : [];
  const firstPet = (rawPets[0] ?? {}) as Record<string, unknown>;
  const petInstance = {
    ...firstPet,
    id: petId,
    ...(typeof firstPet.size !== 'number' ? { size: 462 } : {}),
  };
  /** 事件池（社区形状归一：workStatus 一维逐项升为单元素组，二维保持原样） */
  const rawEvents = (animations.events ?? {}) as Record<string, unknown>;
  const balancePool = Array.isArray(rawEvents.balance)
    ? rawEvents.balance.filter((name): name is string => typeof name === 'string')
    : [];
  const whisperPool = Array.isArray(rawEvents.whisper)
    ? rawEvents.whisper.filter((name): name is string => typeof name === 'string')
    : [];
  const rawWorkStatus = Array.isArray(rawEvents.workStatus) ? rawEvents.workStatus : [];
  /** 工作状态档位池（一维字符串 → 单元素组；已是数组则仅收字符串成员） */
  const workStatusPool: string[][] = rawWorkStatus
    .map((tier) => {
      if (Array.isArray(tier)) {
        return tier.filter((name): name is string => typeof name === 'string');
      }
      return typeof tier === 'string' ? [tier] : [];
    })
    .filter((tier) => tier.length > 0);
  /** 输出契约形状 */
  return {
    idle: animations.idle ?? [],
    turn: animations.turn ?? [],
    drag: animations.drag ?? [],
    clicks: animations.clicks ?? [],
    moves: { ...(moves as Record<string, unknown>), actions: moveActions },
    categories,
    events: { balance: balancePool, whisper: whisperPool, workStatus: workStatusPool },
    sleep: animations.sleep,
    pets: [petInstance],
    // info 扩展字段：人设台词与贴纸索引（扫描器透传，渲染层按实例 packRoot 消费）
    persona: {
      ...(typeof rec.whisperPrompt === 'string' ? { whisperPrompt: rec.whisperPrompt } : {}),
      ...(Array.isArray(rec.sleepRefuseTexts) ? { sleepRefuseTexts: rec.sleepRefuseTexts } : {}),
      ...(Array.isArray(rec.sleepStartTexts) ? { sleepStartTexts: rec.sleepStartTexts } : {}),
      ...(Array.isArray(rec.sleepEndTexts) ? { sleepEndTexts: rec.sleepEndTexts } : {}),
      ...(Array.isArray(rec.workStatusTexts) ? { workStatusTexts: rec.workStatusTexts } : {}),
    },
    ...(rec.memes && typeof rec.memes === 'object' ? { memes: rec.memes } : {}),
  };
}

/** 卸载分包（删除 userData/pet 下相关四件套） */
export async function uninstallPack(packId: string): Promise<{ removedPets: string[] }> {
  const item = MARKET_CATALOG.find((entry) => entry.id === packId);
  if (!item) {
    throw new Error('素材包不存在');
  }
  const petRoot = userPetRoot();
  const removed: string[] = [];
  for (const petId of item.pets) {
    const prefix = path.join(petRoot, `${petId}-`);
    let existed = false;
    for (const suffix of ['config.json', 'avatar.png', 'animation', 'memes']) {
      const target = `${prefix}${suffix}`;
      if (fs.existsSync(target)) {
        existed = true;
        await fsp.rm(target, { recursive: true, force: true });
      }
    }
    if (existed) {
      removed.push(petId);
    }
  }
  return { removedPets: removed };
}

/** 取消安装（下载中断） */
export function cancelInstall(packId: string): boolean {
  const controller = installSessions.get(packId);
  if (!controller) {
    return false;
  }
  controller.abort();
  return true;
}

/** 当前分包安装中判定 */
export function isInstalling(packId: string): boolean {
  return installSessions.has(packId);
}

import fs from 'node:fs/promises';
import path from 'node:path';
import { PERSONALITY_FOLDER_PATH } from '../../../config/folderAssets';

/** 性格文件缓存条目 */
interface PersonalityCacheEntry {
  /** 文件内容 */
  content: string;
  /** 文件 inode（用于检测文件是否被替换） */
  ino: number;
  /** 文件修改时间戳（毫秒） */
  mtimeMs: number;
  /** 文件大小（字节） */
  size: number;
}

/** 性格文件加载结果 */
export interface PersonalityContent {
  /** IDENTITY.md 内容（身份标识：名称/主题） */
  identityMd: string;
  /** SOUL.md 内容（核心人设：性格特质/说话风格/示例对话） */
  soulMd: string;
  /** AGENTS.md 内容（操作规则/回复规则/语音播报规则） */
  agentsMd: string;
  /** USER.md 内容（用户偏好：称呼方式等） */
  userMd: string;
}

/**
 * 性格文件加载器
 * 每次对话时从 PERSONALITY_FOLDER_PATH 读取性格文件（IDENTITY.md / SOUL.md / AGENTS.md / USER.md）
 * 使用 inode/mtime 缓存实现热加载：文件未变化时直接返回缓存，变化时重新读取
 */
class PersonalityLoaderImpl {
  /** IDENTITY.md 缓存 */
  private identityCache: PersonalityCacheEntry | null = null;

  /** SOUL.md 缓存 */
  private soulCache: PersonalityCacheEntry | null = null;

  /** AGENTS.md 缓存 */
  private agentsCache: PersonalityCacheEntry | null = null;

  /** USER.md 缓存 */
  private userCache: PersonalityCacheEntry | null = null;

  /** 读取单个文件（带缓存） */
  private async readFileWithCache(
    filePath: string,
    cache: PersonalityCacheEntry | null,
  ): Promise<{ entry: PersonalityCacheEntry | null; content: string }> {
    try {
      const stat = await fs.stat(filePath);

      /** 缓存命中：inode + mtime + size 均未变化 */
      if (
        cache &&
        cache.ino === stat.ino &&
        cache.mtimeMs === stat.mtimeMs &&
        cache.size === stat.size
      ) {
        return { entry: cache, content: cache.content };
      }

      /** 缓存未命中：重新读取文件 */
      const content = await fs.readFile(filePath, 'utf-8');
      const entry: PersonalityCacheEntry = {
        content,
        ino: stat.ino,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
      };
      return { entry, content };
    } catch {
      /** 文件不存在或读取失败 */
      return { entry: null, content: '' };
    }
  }

  /** 加载所有性格文件（每轮对话调用，inode/mtime 缓存实现热加载） */
  async load(): Promise<PersonalityContent> {
    const identityPath = path.join(PERSONALITY_FOLDER_PATH, 'IDENTITY.md');
    const soulPath = path.join(PERSONALITY_FOLDER_PATH, 'SOUL.md');
    const agentsPath = path.join(PERSONALITY_FOLDER_PATH, 'AGENTS.md');
    const userPath = path.join(PERSONALITY_FOLDER_PATH, 'USER.md');

    const [identityResult, soulResult, agentsResult, userResult] =
      await Promise.all([
        this.readFileWithCache(identityPath, this.identityCache),
        this.readFileWithCache(soulPath, this.soulCache),
        this.readFileWithCache(agentsPath, this.agentsCache),
        this.readFileWithCache(userPath, this.userCache),
      ]);

    /** 更新缓存 */
    this.identityCache = identityResult.entry;
    this.soulCache = soulResult.entry;
    this.agentsCache = agentsResult.entry;
    this.userCache = userResult.entry;

    return {
      identityMd: identityResult.content,
      soulMd: soulResult.content,
      agentsMd: agentsResult.content,
      userMd: userResult.content,
    };
  }

  /** 检查性格文件是否存在 */
  async isAvailable(): Promise<boolean> {
    try {
      await fs.access(path.join(PERSONALITY_FOLDER_PATH, 'SOUL.md'));
      return true;
    } catch {
      return false;
    }
  }

  /** 清除缓存（部署后可调用，强制下次读取时重新加载） */
  clearCache(): void {
    this.identityCache = null;
    this.soulCache = null;
    this.agentsCache = null;
    this.userCache = null;
  }
}

/** 性格文件加载器单例 */
export const PersonalityLoader = new PersonalityLoaderImpl();

/**
 * 构建性格系统提示词段（优先级最高，置于 basePrompt 之前）
 * 从 PERSONALITY_FOLDER_PATH 读取性格文件并拼装为 system prompt 片段
 * 格式对齐 generators（SOUL.md / AGENTS.md / USER.md 原文注入）
 * 文件不存在时返回空字符串，aiRuntime 将使用默认 prompt
 */
export async function buildPersonalitySection(): Promise<string> {
  const personality = await PersonalityLoader.load();

  /** 性格文件全部为空时跳过注入 */
  if (
    !personality.identityMd &&
    !personality.soulMd &&
    !personality.agentsMd &&
    !personality.userMd
  ) {
    return '';
  }

  const sections: string[] = [];

  /**
   * 注入顺序（对齐 generators 格式，原文注入）：
   * 1. IDENTITY.md → 身份标识（名称/主题）
   * 2. SOUL.md → 核心人设（性格特质/说话风格/示例对话/核心原则）
   * 3. USER.md → 用户偏好（称呼方式/交互偏好）
   * 4. AGENTS.md → 操作规则/回复规则/语音播报规则
   */

  // info IDENTITY.md：身份标识（名称/主题），置于最前确立 Agent 身份
  if (personality.identityMd) {
    sections.push(personality.identityMd);
  }

  // info SOUL.md：核心人设 — 原文注入（对齐 generators/soulMd.ts 格式）
  if (personality.soulMd) {
    sections.push(personality.soulMd);
  }

  // info USER.md：用户偏好 — 原文注入（对齐 generators/userMd.ts 格式）
  if (personality.userMd) {
    sections.push(personality.userMd);
  }

  // info AGENTS.md：操作规则/回复规则 — 原文注入（对齐 generators/agentsMd.ts 格式）
  if (personality.agentsMd) {
    sections.push(personality.agentsMd);
  }

  return sections.join('\n\n---\n\n');
}

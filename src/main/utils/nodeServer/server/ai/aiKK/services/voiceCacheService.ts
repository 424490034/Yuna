import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { KK_VOICE_CACHE_PATH } from '../../../../../../config/folderAssets';
import { VoiceConfigStore } from './voiceConfigStore';
import TTSEngineFactory from './ttsEngineFactory';
import type {
  TTSEngineType,
  VoiceCacheEntry,
  VoiceCachePhrase,
  VoiceCacheGenerateResponse,
  VoiceCacheListResponse,
  VoiceCacheClearResponse,
} from '../../../../types/ai/aikkVoiceTypes';
import { KK_VOICE_PHRASES } from '../../../../types/ai/aikkVoiceTypes';

/** 缓存索引文件名 */
const CACHE_INDEX_FILE = 'cache_index.json';

/** 缓存总大小上限（200MB） */
const MAX_CACHE_SIZE = 200 * 1024 * 1024;

/** 单次缓存生成总体超时（5 分钟） */
const GENERATE_TIMEOUT = 5 * 60 * 1000;

/** phraseId 合法格式正则 */
const PHRASE_ID_PATTERN = /^[a-z]+_\d+$/;

/** 语音缓存服务（单例），负责常用短语的预生成、缓存查询和缓存管理 */
class VoiceCacheService {
  /** 单例实例 */
  private static instance: VoiceCacheService;
  /** 缓存索引（phraseId → VoiceCacheEntry） */
  private cacheIndex: Map<string, VoiceCacheEntry> = new Map();
  /** 是否正在生成缓存 */
  private generating = false;
  /** 缓存生成取消标志 */
  private generateAborted = false;

  /** 私有构造函数，初始化时加载缓存索引 */
  private constructor() {
    this.ensureCacheDir();
    this.loadIndex();
  }

  /** 获取单例实例 */
  static getInstance(): VoiceCacheService {
    if (!VoiceCacheService.instance) {
      VoiceCacheService.instance = new VoiceCacheService();
    }
    return VoiceCacheService.instance;
  }

  /** 确保缓存目录存在 */
  private ensureCacheDir(): void {
    if (!fs.existsSync(KK_VOICE_CACHE_PATH)) {
      fs.mkdirSync(KK_VOICE_CACHE_PATH, { recursive: true });
    }
  }

  /** 获取缓存索引文件路径 */
  private getIndexFilePath(): string {
    return path.join(KK_VOICE_CACHE_PATH, CACHE_INDEX_FILE);
  }

  /** 校验缓存条目的 filePath 是否在缓存目录内（防投毒） */
  private isValidCachePath(filePath: string): boolean {
    const normalized = path.normalize(filePath);
    const normalizedCacheDir = path.normalize(KK_VOICE_CACHE_PATH) + path.sep;
    return normalized.startsWith(normalizedCacheDir);
  }

  /** 校验 phraseId 格式是否合法 */
  private isValidPhraseId(phraseId: unknown): phraseId is string {
    return typeof phraseId === 'string' && PHRASE_ID_PATTERN.test(phraseId);
  }

  /** 运行时校验缓存条目字段完整性 */
  private isValidEntry(entry: unknown): entry is VoiceCacheEntry {
    if (!entry || typeof entry !== 'object') return false;
    const e = entry as Record<string, unknown>;
    return (
      this.isValidPhraseId(e.phraseId) &&
      typeof e.text === 'string' &&
      typeof e.filePath === 'string' &&
      typeof e.engine === 'string' &&
      typeof e.createdAt === 'number' &&
      typeof e.fileSize === 'number' &&
      this.isValidCachePath(e.filePath as string)
    );
  }

  /** 从磁盘加载缓存索引，校验每条记录的路径安全性 */
  private loadIndex(): void {
    const indexPath = this.getIndexFilePath();
    if (!fs.existsSync(indexPath)) {
      this.cacheIndex = new Map();
      return;
    }

    try {
      const raw = fs.readFileSync(indexPath, 'utf8');
      const parsed: unknown = JSON.parse(raw);

      if (!Array.isArray(parsed)) {
        this.cacheIndex = new Map();
        return;
      }

      /** 仅保留通过校验的条目 */
      const validEntries: VoiceCacheEntry[] = [];
      for (const item of parsed) {
        if (!this.isValidEntry(item)) {
          continue;
        }

        /** 二次校验文件实际存在 */
        if (fs.existsSync(item.filePath)) {
          validEntries.push(item);
        }
      }

      this.cacheIndex = new Map(validEntries.map((e) => [e.phraseId, e]));
      this.saveIndex();
    } catch {
      this.cacheIndex = new Map();
    }
  }

  /** 将缓存索引持久化到磁盘（原子写入：先写临时文件再重命名） */
  private saveIndex(): void {
    const indexPath = this.getIndexFilePath();
    const tempPath = indexPath + '.tmp';
    const entries = Array.from(this.cacheIndex.values());
    fs.writeFileSync(tempPath, JSON.stringify(entries, null, 2), 'utf8');
    fs.renameSync(tempPath, indexPath);
  }

  /** 根据短语文本和情绪生成缓存文件名 */
  private getCacheFileName(phrase: VoiceCachePhrase, engine: TTSEngineType): string {
    const hash = crypto
      .createHash('md5')
      .update(`${phrase.id}_${phrase.text}_${phrase.emotion}_${engine}`)
      .digest('hex')
      .slice(0, 12);
    return `${phrase.id}_${engine}_${hash}.mp3`;
  }

  /** 获取缓存音频文件路径 */
  private getCacheFilePath(fileName: string): string {
    return path.join(KK_VOICE_CACHE_PATH, fileName);
  }

  /** 查询缓存，命中则返回音频文件路径，未命中返回 null */
  getCachedAudio(phraseId: string): string | null {
    const entry = this.cacheIndex.get(phraseId);
    if (!entry) {
      return null;
    }

    /** 安全校验路径 */
    if (!this.isValidCachePath(entry.filePath)) {
      this.cacheIndex.delete(phraseId);
      this.saveIndex();
      return null;
    }

    /** 二次校验文件存在性 */
    if (!fs.existsSync(entry.filePath)) {
      this.cacheIndex.delete(phraseId);
      this.saveIndex();
      return null;
    }

    return entry.filePath;
  }

  /** 预生成所有常用短语的语音缓存，支持取消和超时 */
  async generateCache(force = false): Promise<VoiceCacheGenerateResponse> {
    if (this.generating) {
      return {
        success: false,
        generatedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        error: '缓存正在生成中，请稍后再试',
      };
    }

    /** 检查缓存总大小 */
    const currentSize = this.getCurrentCacheSize();
    if (currentSize >= MAX_CACHE_SIZE && !force) {
      return {
        success: false,
        generatedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        error: '缓存总大小已达上限，请先清理缓存',
      };
    }

    this.generating = true;
    this.generateAborted = false;
    let generatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    /** 总体超时控制 */
    const startTime = Date.now();

    try {
      const config = VoiceConfigStore.getInstance().getConfig();
      const engine = config.engine;

      for (const phrase of KK_VOICE_PHRASES) {
        /** 检查取消标志和超时 */
        if (this.generateAborted || Date.now() - startTime > GENERATE_TIMEOUT) {
          break;
        }

        /** 非强制模式下跳过已有缓存 */
        if (!force && this.cacheIndex.has(phrase.id)) {
          const existing = this.cacheIndex.get(phrase.id)!;
          if (fs.existsSync(existing.filePath)) {
            skippedCount++;
            continue;
          }
        }

        try {
          const fileName = this.getCacheFileName(phrase, engine);
          const filePath = this.getCacheFilePath(fileName);

          /** 合成语音到缓存文件 */
          await this.synthesizePhrase(phrase, engine, filePath);

          /** 记录缓存条目 */
          const stat = fs.statSync(filePath);
          const entry: VoiceCacheEntry = {
            phraseId: phrase.id,
            text: phrase.text,
            filePath,
            engine,
            createdAt: Date.now(),
            fileSize: stat.size,
          };
          this.cacheIndex.set(phrase.id, entry);
          generatedCount++;
        } catch {
          failedCount++;
        }
      }

      /** 持久化索引 */
      this.saveIndex();

      return {
        success: true,
        generatedCount,
        skippedCount,
        failedCount,
      };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'unknown error';
      return {
        success: false,
        generatedCount,
        skippedCount,
        failedCount,
        error: errorMsg,
      };
    } finally {
      this.generating = false;
      this.generateAborted = false;
    }
  }

  /** 取消正在进行的缓存生成 */
  abortGenerate(): void {
    this.generateAborted = true;
  }

  /** 使用 TTS 引擎工厂合成单个短语的语音（自动处理降级） */
  private async synthesizePhrase(
    phrase: VoiceCachePhrase,
    _engine: TTSEngineType,
    outputPath: string
  ): Promise<void> {
    await TTSEngineFactory.getInstance().synthesize(phrase.text, {
      emotion: phrase.emotion,
      outputFile: outputPath,
    });
  }

  /** 获取当前缓存总大小（字节） */
  private getCurrentCacheSize(): number {
    let totalSize = 0;
    for (const [, entry] of this.cacheIndex) {
      totalSize += entry.fileSize;
    }
    return totalSize;
  }

  /** 获取缓存列表 */
  getCacheList(): VoiceCacheListResponse {
    const entries = Array.from(this.cacheIndex.values());
    const totalSize = this.getCurrentCacheSize();
    return {
      entries,
      total: entries.length,
      totalSize,
    };
  }

  /** 清理所有缓存文件和索引（仅删除缓存目录内的文件） */
  clearCache(): VoiceCacheClearResponse {
    let clearedCount = 0;

    for (const [, entry] of this.cacheIndex) {
      /** 安全校验：仅删除缓存目录内的文件 */
      if (!this.isValidCachePath(entry.filePath)) {
        continue;
      }

      try {
        if (fs.existsSync(entry.filePath)) {
          fs.unlinkSync(entry.filePath);
          clearedCount++;
        }
      } catch {
        /* 忽略删除失败 */
      }
    }

    this.cacheIndex.clear();
    this.saveIndex();

    return {
      success: true,
      clearedCount,
    };
  }
}

export default VoiceCacheService;

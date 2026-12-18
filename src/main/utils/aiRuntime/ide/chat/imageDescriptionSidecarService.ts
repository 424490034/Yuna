/**
 * imageDescriptionSidecarService — 图片文本描述 sidecar 服务
 * 面向不支持图片输入的目标模型：按内容寻址缓存图片描述，同键并发单飞，
 * 命中内存/磁盘 sidecar 时免二次生成；生成失败不抛错，调用方按降级文案收尾。
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { LRUCache } from 'lru-cache';

import { buildImageContentAddressKey } from './imageContentAddressCore';
import type {
  ImageDescribeFn,
  ImageDescriptionRequest,
  ImageDescriptionResult,
  ImageDescriptionSidecarOptions,
} from './imageDescriptionSidecarTypes';

/** 默认描述超时 */
const DEFAULT_TIMEOUT_MS = 20_000;

/** 失败后再次尝试的间隔 */
const DEFAULT_RETRY_DELAY_MS = 60_000;

/** 并发生成上限（不同内容键之间） */
const DEFAULT_CONCURRENCY = 4;

/** 内存缓存条目上限 */
const DEFAULT_MEMORY_ENTRIES = 512;

/** 默认 sidecar 根目录（v2：带像素框 OCR 描述，旧无坐标文本缓存不再复用） */
function defaultSidecarRoot(): string {
  return path.join(os.tmpdir(), 'yuna-image-descriptions-v2');
}

/** 计算字节 sha256 */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** 带超时收尾的执行 */
async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`描述生成超时（>${timeoutMs}ms）`)), timeoutMs);
    (timer as { unref?: () => void }).unref?.();
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/** 图片描述 sidecar */
export class ImageDescriptionSidecar {
  private readonly describe: ImageDescribeFn;
  private readonly rootDir: string;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly concurrency: number;
  /** 内存缓存（键 → 描述） */
  private readonly memory: LRUCache<string, string>;
  /** 进行中的单飞任务（键 → Promise） */
  private readonly pending = new Map<string, Promise<ImageDescriptionResult>>();
  /** 失败冷却截止时间（键 → 时间戳） */
  private readonly failureUntil = new Map<string, number>();
  /** 待执行队列 */
  private readonly waiters: Array<() => void> = [];
  /** 当前并发生成数 */
  private active = 0;
  /** 根目录初始化 Promise */
  private rootReady: Promise<void> | undefined;

  constructor(options: ImageDescriptionSidecarOptions) {
    this.describe = options.describe;
    this.rootDir = options.rootDir ?? defaultSidecarRoot();
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
    this.memory = new LRUCache<string, string>({
      max: Math.max(1, options.maxMemoryEntries ?? DEFAULT_MEMORY_ENTRIES),
    });
  }

  /**
   * 读取或生成描述（永不抛错）。
   * @param request 图片描述请求
   * @returns 描述结果
   */
  async describeFor(request: ImageDescriptionRequest): Promise<ImageDescriptionResult> {
    const key = buildImageContentAddressKey({
      sha256: request.sha256 ?? sha256Hex(request.bytes),
      mimeType: request.mimeType,
      width: request.width,
      height: request.height,
    });
    const pending = this.pending.get(key);
    if (pending) {
      return pending;
    }
    const memory = this.memory.get(key);
    if (memory) {
      return { key, text: memory, outcome: 'described', reused: true };
    }
    const disk = await this.readSidecar(key);
    if (disk) {
      this.memory.set(key, disk);
      return { key, text: disk, outcome: 'described', reused: true };
    }
    // info 磁盘读取期间可能已有同键任务启动，二次核对保证单飞
    const raced = this.pending.get(key);
    if (raced) {
      return raced;
    }
    const retryAt = this.failureUntil.get(key);
    if (retryAt !== undefined && Date.now() < retryAt) {
      return { key, text: null, outcome: 'unavailable', reused: false };
    }
    const task = this.runWithLimit(() => this.generate(key, request)).finally(() => {
      this.pending.delete(key);
    });
    this.pending.set(key, task);
    return task;
  }

  /** 执行生成并落盘（失败仅登记冷却，不抛出） */
  private async generate(
    key: string,
    request: ImageDescriptionRequest,
  ): Promise<ImageDescriptionResult> {
    try {
      const generated = await withTimeout(
        Promise.resolve().then(() => this.describe(request)),
        this.timeoutMs,
      );
      const text = typeof generated === 'string' ? generated.trim() : '';
      if (!text) {
        this.failureUntil.set(key, Date.now() + this.retryDelayMs);
        return { key, text: null, outcome: 'unavailable', reused: false };
      }
      this.memory.set(key, text);
      // info 落盘失败只损失后续复读机会，不影响本次描述可用
      await this.writeSidecar(key, text).catch(() => undefined);
      this.failureUntil.delete(key);
      return { key, text, outcome: 'described', reused: false };
    } catch {
      this.failureUntil.set(key, Date.now() + this.retryDelayMs);
      return { key, text: null, outcome: 'unavailable', reused: false };
    }
  }

  /** 读取磁盘 sidecar */
  private async readSidecar(key: string): Promise<string | null> {
    try {
      const text = (await fs.readFile(this.sidecarPath(key), 'utf8')).trim();
      return text || null;
    } catch {
      // info 未命中或不可读都按未命中处理
      return null;
    }
  }

  /** 写入磁盘 sidecar */
  private async writeSidecar(key: string, text: string): Promise<void> {
    await this.ensureRoot();
    await fs.writeFile(this.sidecarPath(key), text, 'utf8');
  }

  /** 确保根目录存在（并发只执行一次） */
  private async ensureRoot(): Promise<void> {
    this.rootReady ??= fs.mkdir(this.rootDir, { recursive: true }).then(() => undefined);
    await this.rootReady;
  }

  /** sidecar 文件路径（键已校验为文件名安全） */
  private sidecarPath(key: string): string {
    return path.join(this.rootDir, `${key}.description.md`);
  }

  /** 受并发上限约束执行 */
  private async runWithLimit<T>(operation: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await operation();
    } finally {
      this.release();
    }
  }

  /** 获取并发槽位 */
  private async acquire(): Promise<void> {
    if (this.active < this.concurrency) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
    this.active += 1;
  }

  /** 释放并发槽位并唤醒等待者 */
  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }
}

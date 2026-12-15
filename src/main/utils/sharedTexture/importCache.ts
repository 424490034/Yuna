/**
 * 主进程侧纹理导入缓存：同一纹理跨帧复用一次 Electron import，
 * 渲染层每帧只转移该 import，减少 GPU 进程反复创建/销毁共享图像的开销。
 */
import type { SharedTextureIngressBindings } from './types';

/** Electron 平台形式的原生句柄 */
type SharedTextureNativeHandle = { ioSurface: Buffer } | { ntHandle: Buffer };

/** 帧声明的像素描述 */
export interface CachedTextureInfo {
  /** 帧宽 */
  width: number;
  /** 帧高 */
  height: number;
  /** 像素格式 */
  pixelFormat: 'bgra' | 'rgba';
}

/** 借给单帧的缓存导入 */
export interface SharedTextureImportLease {
  /** 当前导入（租约期内可转移到渲染层） */
  readonly imported: Electron.SharedTextureImportedSubtle;
  /** 记录渲染层创建同步令牌 */
  delivered(token: Electron.SharedTextureSyncToken): void;
  /** 帧已结算，可在空闲后释放导入 */
  release(): void;
}

/** 导入空闲保留时长（毫秒） */
export const IMPORT_IDLE_MS = 3000;
/** 最多缓存的导入条数 */
export const IMPORT_CACHE_ENTRIES = 32;

/** 单条缓存条目 */
interface Entry {
  /** 纹理主进程本地句柄 */
  readonly handle: Buffer;
  /** 纹理像素描述 */
  readonly texture: CachedTextureInfo;
  /** Electron 导入对象 */
  readonly imported: Electron.SharedTextureImportedSubtle;
  /** 未结算的帧数量 */
  leased: number;
  /** 最近使用时间 */
  lastUsed: number;
  /** 最新的渲染层创建同步令牌 */
  token: Electron.SharedTextureSyncToken | undefined;
  /** 是否已在 clear 时退役（等最后一个租约结算后删除） */
  retired: boolean;
}

/** 转换为主平台句柄结构 */
function nativeHandle(handle: Buffer): SharedTextureNativeHandle {
  return process.platform === 'win32' ? { ntHandle: handle } : { ioSurface: handle };
}

/** 判断像素描述是否一致 */
function sameTexture(entry: Entry, texture: CachedTextureInfo): boolean {
  return entry.texture.width === texture.width
    && entry.texture.height === texture.height
    && entry.texture.pixelFormat === texture.pixelFormat;
}

/**
 * 单个 ingress 的导入缓存：按句柄标识的纹理复用导入。
 * acquire 接管传入句柄（已知纹理立即释放重复句柄；新纹理随条目释放；导入失败先释放再抛出）。
 */
export class SharedTextureImportCache {
  /** 当前缓存条目列表 */
  private readonly entries: Entry[] = [];
  /** 空闲清理定时器 */
  private sweep: ReturnType<typeof setTimeout> | undefined;

  /**
   * @param bindings - 提供句柄比较与释放的 ingress 绑定
   * @param importTexture - Electron 导入函数
   */
  constructor(
    private readonly bindings: Pick<SharedTextureIngressBindings, 'sameTexture' | 'release'>,
    private readonly importTexture: (info: Electron.SharedTextureImportTextureInfo) => Electron.SharedTextureImportedSubtle,
  ) {}

  /** 当前缓存条目数 */
  get size(): number {
    return this.entries.length;
  }

  /**
   * 借出指定纹理的导入；未知纹理先导入。
   * @param handle - 已交付的主进程本地句柄（由缓存接管）
   * @param texture - 帧像素描述
   * @returns 导入租约；Electron 导入失败时先释放句柄再抛出
   */
  acquire(handle: Buffer, texture: CachedTextureInfo): SharedTextureImportLease {
    // 查找相同纹理且句柄一致的已有条目
    let entry = this.entries.find(
      (candidate) => sameTexture(candidate, texture) && this.bindings.sameTexture(candidate.handle, handle),
    );
    if (entry !== undefined) {
      this.bindings.release(handle);
    } else {
      // 导入新纹理
      let imported: Electron.SharedTextureImportedSubtle;
      try {
        imported = this.importTexture({
          handle: nativeHandle(handle),
          pixelFormat: texture.pixelFormat,
          codedSize: { width: texture.width, height: texture.height },
          colorSpace: { primaries: 'bt709', transfer: 'srgb', matrix: 'rgb', range: 'full' },
        });
      } catch (error) {
        this.bindings.release(handle);
        throw error;
      }
      this.evictBeyondLimit();
      entry = { handle, texture, imported, leased: 0, lastUsed: 0, token: undefined, retired: false };
      this.entries.push(entry);
    }
    // 当前条目引用（闭包持有）
    const held = entry;
    held.leased++;
    held.lastUsed = Date.now();
    // 租约释放标记
    let released = false;
    return {
      imported: held.imported,
      delivered(token) {
        held.token = token;
      },
      release: () => {
        if (released) {
          return;
        }
        released = true;
        held.leased--;
        held.lastUsed = Date.now();
        if (held.leased !== 0) {
          return;
        }
        if (held.retired) {
          this.drop(held);
        } else {
          this.scheduleSweep(IMPORT_IDLE_MS);
        }
      },
    };
  }

  /** 立即丢弃所有空闲导入，并退役仍有租约的导入 */
  clear(): void {
    if (this.sweep !== undefined) {
      clearTimeout(this.sweep);
      this.sweep = undefined;
    }
    for (const entry of this.entries.splice(0)) {
      if (entry.leased === 0) {
        this.drop(entry);
      } else {
        entry.retired = true;
      }
    }
  }

  /** 超出上限时淘汰最久未使用的空闲条目 */
  private evictBeyondLimit(): void {
    if (this.entries.length < IMPORT_CACHE_ENTRIES) {
      return;
    }
    // 被选中的淘汰对象
    let victim: Entry | undefined;
    for (const entry of this.entries) {
      if (entry.leased === 0 && (victim === undefined || entry.lastUsed < victim.lastUsed)) {
        victim = entry;
      }
    }
    if (victim === undefined) {
      return;
    }
    this.entries.splice(this.entries.indexOf(victim), 1);
    this.drop(victim);
  }

  /** 安排一次空闲清理 */
  private scheduleSweep(delayMs: number): void {
    if (this.sweep !== undefined) {
      return;
    }
    this.sweep = setTimeout(() => {
      this.sweep = undefined;
      this.sweepIdle();
    }, delayMs);
    this.sweep.unref();
  }

  /** 清理空闲超时的条目，并为剩余空闲条目安排下一次清理 */
  private sweepIdle(): void {
    // 当前时间
    const now = Date.now();
    // 最近到期剩余时间
    let soonest: number | undefined;
    for (const entry of [...this.entries]) {
      if (entry.leased !== 0) {
        continue;
      }
      const remaining = entry.lastUsed + IMPORT_IDLE_MS - now;
      if (remaining <= 0) {
        this.entries.splice(this.entries.indexOf(entry), 1);
        this.drop(entry);
      } else if (soonest === undefined || remaining < soonest) {
        soonest = remaining;
      }
    }
    if (soonest !== undefined) {
      this.scheduleSweep(soonest);
    }
  }

  /** 设置渲染层释放令牌并释放导入与句柄 */
  private drop(entry: Entry): void {
    try {
      if (entry.token !== undefined) {
        entry.imported.setReleaseSyncToken(entry.token);
      }
    } catch (error) {
      // GPU 进程已退出时令牌可能被拒绝，直接释放即可
      console.error('共享纹理释放同步令牌被拒绝', error);
    }
    entry.imported.release();
    this.bindings.release(entry.handle);
  }
}

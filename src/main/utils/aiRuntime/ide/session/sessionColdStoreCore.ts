// info 会话冷存储核心：把不再进入模型上下文的大字段外置到会话目录内的 append-only spill 文件
// info 读取透明回载（读到的字段重新落回内存），重复未变字段复用既有副本
// info spill 以引用关系存活：任一持有对象仍外置字段时，其存储不会被回收
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { aiLogger } from '../../../logger';

// info 字段 JSON 短于此长度仍留内存（访问器开销与收益相当）
const MIN_STOW_CHARS = 2048;

// info 已外置字段在 spill 文件中的位置
interface ColdSlot {
  // info 所属存储
  store: ColdStore;
  // info 字段名
  key: string;
  // info 起始字节偏移
  offset: number;
  // info 字节长度
  bytes: number;
  // info JSON 的 sha256，用于判定是否仍为同一份内容
  hash: string;
  // info JSON 字符长度（与 hash 一并判定）
  chars: number;
}

// info 单个持有对象的外置记录
interface ColdRecord {
  // info 已外置字段
  slots: ColdSlot[];
  // info 过小或不可序列化的字段（后续跳过，不再序列化）
  settled: string[];
}

// info 持有对象上的外置记录标记；不可枚举，避免被展开/复制带走
const kCold = Symbol('session.coldStore.record');

// info 携带外置标记的持有对象
interface ColdHolder {
  // info 外置记录
  [kCold]?: ColdRecord;
}

// info 取该持有对象的外置记录（缺省创建）
function recordOf(holder: object): ColdRecord {
  const tagged = holder as ColdHolder;
  let record = tagged[kCold];
  if (!record) {
    record = { slots: [], settled: [] };
    Object.defineProperty(holder, kCold, { value: record, configurable: true });
  }
  return record;
}

// info 瞬态读取深度；大于 0 时读取不保留字段（整卷序列化/克隆用）
let transientReads = 0;

/**
 * 在瞬态读取下执行：期间读到的外置字段不保留，仍留在 spill 中。
 * 供整份会话序列化、整体克隆等一次性读取全量历史又不愿拉回内存的路径使用。
 * @param read 待执行的同步读取
 * @returns 读取结果
 */
export function readColdTransiently<T>(read: () => T): T {
  transientReads++;
  try {
    return read();
  } finally {
    transientReads--;
  }
}

// info 回收存储时关闭并删除 spill 文件（Windows 无法打开即删，只能此时清理）
const spillFiles = new FinalizationRegistry<{ fd: number; file: string | undefined }>(({ fd, file }) => {
  try {
    fs.closeSync(fd);
    if (file) {
      fs.unlinkSync(file);
    }
  } catch {
    // info 已不存在：无需处理
  }
});

// info 单个会话的 spill 文件；见模块说明
export class ColdStore {
  // info 文件描述符
  readonly #fd: number;
  // info 已写入字节数
  #size = 0;
  // info 写入是否已失败（失败后不再尝试，历史留内存）
  #failed = false;
  // info 文件路径（POSIX 打开即删后为 undefined）
  readonly #file: string | undefined;

  private constructor(fd: number, file: string | undefined) {
    this.#fd = fd;
    this.#file = file;
  }

  /**
   * 在 dir 内创建 spill 文件（会话数据目录内，非仓库固定临时路径）。
   * POSIX 打开即 unlink，崩溃不留残余；Windows 待回收时删除。
   * @param dir spill 文件所在目录
   * @returns 存储实例；创建失败返回 undefined（调用方保留内存）
   */
  static open(dir: string): ColdStore | undefined {
    const unlinkOpen = process.platform !== 'win32';
    const file = path.join(dir, `.session-cold-${process.pid}-${randomUUID()}`);
    let fd: number;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fd = fs.openSync(file, 'wx+', 0o600);
    } catch (error) {
      aiLogger.warn(`[ide-agent] 会话冷存储不可用，历史保留内存: ${String(error)}`);
      return undefined;
    }
    let unlinked = false;
    if (unlinkOpen) {
      try {
        fs.unlinkSync(file);
        unlinked = true;
      } catch {
        // info 无法打开即删：待回收时删除
      }
    }
    const store = new ColdStore(fd, unlinked ? undefined : file);
    spillFiles.register(store, { fd, file: unlinked ? undefined : file });
    return store;
  }

  /**
   * 把 holder[key] 外置到 spill，留下透明回载的访问器。
   * 字段缺失、已外置、过小或不可序列化时无操作；写入失败后不再尝试。
   * @param holder 持有对象
   * @param key 字段名
   */
  stow(holder: object, key: string): void {
    if (this.#failed || (holder as ColdHolder)[kCold]?.settled.includes(key)) {
      return;
    }
    const descriptor = Object.getOwnPropertyDescriptor(holder, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.configurable) {
      return;
    }
    const value: unknown = descriptor.value;
    if (value === null || (typeof value !== 'object' && typeof value !== 'string')) {
      return;
    }
    let json: string | undefined;
    try {
      json = JSON.stringify(value);
    } catch {
      json = undefined;
    }
    const record = recordOf(holder);
    if (json === undefined || json.length < MIN_STOW_CHARS) {
      record.settled.push(key);
      return;
    }
    const hash = createHash('sha256').update(json).digest('hex');
    const prior = record.slots.find((slot) => slot.key === key);
    let slot = prior;
    if (!slot || slot.store !== this || slot.hash !== hash || slot.chars !== json.length) {
      const spilled = this.#append(json);
      if (!spilled) {
        return;
      }
      slot = { store: this, key, offset: spilled.offset, bytes: spilled.bytes, hash, chars: json.length };
      if (prior) {
        record.slots[record.slots.indexOf(prior)] = slot;
      } else {
        record.slots.push(slot);
      }
    }
    const kept = slot;
    Object.defineProperty(holder, key, {
      get(this: object) {
        const loaded = kept.store.#read(kept);
        if (transientReads === 0) {
          keep(this, key, loaded);
        }
        return loaded;
      },
      set(this: object, next: unknown) {
        keep(this, key, next);
      },
      enumerable: descriptor.enumerable,
      configurable: true,
    });
  }

  // info 追加一段 JSON，返回其在文件中的位置
  #append(json: string): { offset: number; bytes: number } | undefined {
    const data = Buffer.from(json, 'utf8');
    const offset = this.#size;
    try {
      let written = 0;
      while (written < data.length) {
        written += fs.writeSync(this.#fd, data, written, data.length - written, offset + written);
      }
    } catch (error) {
      this.#failed = true;
      aiLogger.warn(`[ide-agent] 会话冷存储写入失败，历史保留内存: ${String(error)}`);
      return undefined;
    }
    this.#size += data.length;
    return { offset, bytes: data.length };
  }

  // info 从文件读回一段 JSON
  #read(slot: ColdSlot): unknown {
    const data = Buffer.allocUnsafe(slot.bytes);
    let read = 0;
    while (read < slot.bytes) {
      const count = fs.readSync(this.#fd, data, read, slot.bytes - read, slot.offset + read);
      if (count === 0) {
        throw new Error(`会话冷存储字段 "${slot.key}" 读取不足 ${slot.bytes - read} 字节`);
      }
      read += count;
    }
    return JSON.parse(data.toString('utf8'));
  }

  // info 已写入 spill 的字节数（观测/判定复用）
  get spilledBytes(): number {
    return this.#size;
  }
  // info 关闭并删除 spill 文件（仅测试与显式释放使用）
  dispose(): void {
    try {
      fs.closeSync(this.#fd);
    } catch {
      // info 已关闭
    }
    if (this.#file) {
      try {
        fs.unlinkSync(this.#file);
      } catch {
        // info 已删除
      }
    }
  }
}

// info 把访问器还原为普通数据属性
function keep(holder: object, key: string, value: unknown): void {
  Object.defineProperty(holder, key, { value, writable: true, enumerable: true, configurable: true });
}

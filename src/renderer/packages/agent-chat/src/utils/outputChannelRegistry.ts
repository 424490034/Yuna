/**
 * outputChannelRegistry — Output 通道注册/聚合（IDE 内置通道 + 扩展通道 + 日志内容源）。
 *
 * 官方语义锚定：注册表（Extension.OutputChannels）幂等注册并广播注册/移除事件；
 * 扩展通道命名 `extension-output-<extensionId>-#<counter>-<label>`（计数器按扩展维度自增）；
 * 内容为追加型文本，超出上限从头丢弃最旧行（本地缓冲版取固定上限防内存膨胀）。
 */

/** 通道内容缓冲上限（字符数，约 10000 行 × 100 字符量级） */
export const OUTPUT_CHANNEL_BUFFER_LIMIT = 1_000_000;

/** 扩展通道命名计数器（扩展 id → 已分配序号；官方 MainThreadOutputService 相同池） */
const extensionIdPool = new Map<string, number>();

/** 官方扩展通道 id 前缀 */
const EXTENSION_OUTPUT_PREFIX = 'extension-output';

/** 通道描述（与官方 IOutputChannelDescriptor 的 id/label/log 子集同构） */
export interface YunaOutputChannelDescriptor {
  /** 通道 id */
  id: string;
  /** 展示名 */
  label: string;
  /** 是否为日志型通道（级别过滤语义） */
  log: boolean;
}

/** 通道缓冲实例（append/appendLine/clear/getValue/onDidChange） */
export interface YunaOutputChannelBuffer {
  /** 追加原始文本（自动截断超限旧内容） */
  append(value: string): void;
  /** 追加一行 */
  appendLine(value: string): void;
  /** 清空通道内容 */
  clear(): void;
  /** 整体替换通道内容（官方 replace 语义） */
  replace(value: string): void;
  /** 当前缓冲全文 */
  getValue(): string;
  /** 订阅内容变更（返回退订函数） */
  onDidChange(listener: () => void): () => void;
}

/** 通道注册事件监听 */
type ChannelListener = (channelId: string) => void;

/** 通道缓冲对象（描述 + 内容缓冲） */
class ChannelEntry {
  readonly descriptor: YunaOutputChannelDescriptor;
  /** 内容变更监听（append/clear 触发） */
  private readonly changeListeners = new Set<() => void>();
  private value = '';

  constructor(descriptor: YunaOutputChannelDescriptor) {
    this.descriptor = descriptor;
  }

  /** 追加文本：超限时从头丢弃最旧内容 */
  append(value: string): void {
    this.value += value;
    if (this.value.length > OUTPUT_CHANNEL_BUFFER_LIMIT) {
      this.value = this.value.slice(this.value.length - OUTPUT_CHANNEL_BUFFER_LIMIT);
    }
    this.notifyChange();
  }

  /** 清空 */
  clear(): void {
    this.value = '';
    this.notifyChange();
  }

  /** 整体替换内容（同样受缓冲上限约束，保留尾部） */
  replace(value: string): void {
    this.value = value.length > OUTPUT_CHANNEL_BUFFER_LIMIT
      ? value.slice(value.length - OUTPUT_CHANNEL_BUFFER_LIMIT)
      : value;
    this.notifyChange();
  }

  /** 订阅内容变更（返回退订函数） */
  onDidChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  /** 通知内容变更 */
  private notifyChange(): void {
    for (const listener of this.changeListeners) {
      listener();
    }
  }

  /** 追加一行 */
  appendLine(value: string): void {
    this.append(`${value}\n`);
  }

  /** 取全文 */
  getValue(): string {
    return this.value;
  }
}

/** 通道注册表（幂等注册 + 缓冲管理 + 事件通知） */
export class OutputChannelBufferRegistry {
  private readonly channels = new Map<string, ChannelEntry>();
  private readonly registerListeners = new Set<ChannelListener>();
  private readonly removeListeners = new Set<ChannelListener>();

  /** 注册通道（同 id 幂等，首个胜出） */
  registerChannel(descriptor: YunaOutputChannelDescriptor): void {
    if (this.channels.has(descriptor.id)) {
      return;
    }
    this.channels.set(descriptor.id, new ChannelEntry(descriptor));
    for (const listener of this.registerListeners) {
      listener(descriptor.id);
    }
  }

  /** 移除通道（缓冲一并丢弃） */
  removeChannel(id: string): void {
    if (!this.channels.delete(id)) {
      return;
    }
    for (const listener of this.removeListeners) {
      listener(id);
    }
  }

  /** 全部通道描述（按注册序） */
  getChannels(): YunaOutputChannelDescriptor[] {
    return [...this.channels.values()].map((entry) => entry.descriptor);
  }

  /** 按 id 取通道描述 */
  getChannel(id: string): YunaOutputChannelDescriptor | undefined {
    return this.channels.get(id)?.descriptor;
  }

  /** 按 id 取通道内容缓冲（未注册返回 undefined） */
  getChannelBuffer(id: string): YunaOutputChannelBuffer | undefined {
    return this.channels.get(id) ?? undefined;
  }

  /** 订阅通道注册事件（返回退订函数） */
  onDidRegisterChannel(listener: ChannelListener): () => void {
    this.registerListeners.add(listener);
    return () => this.registerListeners.delete(listener);
  }

  /** 订阅通道移除事件（返回退订函数） */
  onDidRemoveChannel(listener: ChannelListener): () => void {
    this.removeListeners.add(listener);
    return () => this.removeListeners.delete(listener);
  }
}

/** 进程级单例 */
let singleton: OutputChannelBufferRegistry | null = null;

/** 取全局通道注册表单例 */
export function getOutputChannelBufferRegistry(): OutputChannelBufferRegistry {
  if (!singleton) {
    singleton = new OutputChannelBufferRegistry();
  }
  return singleton;
}

/** 测试与重载场景复位（生产不调用） */
export function resetOutputChannelRegistryForTest(): void {
  extensionIdPool.clear();
  singleton = null;
  logStoreSingleton = null;
}

/** 输出日志内容条目（追加型文本 + 累计字节数） */
class OutputLogChunk {
  /** 已写入文本 */
  text = '';
  /** 累计 UTF-8 字节数（官方 till 偏移口径） */
  bytes = 0;
}

/** UTF-8 编解码器（偏移换算用；Electron 与测试环境均可用） */
const logEncoder = new TextEncoder();
const logDecoder = new TextDecoder();

/**
 * 输出通道日志内容源：扩展 append 文本经主线程 logger 落到此处，
 * 官方 update(mode, till) 的 till 即这里累计的字节偏移（两侧口径一致）。
 */
export class IdeOutputLogStore {
  /** 资源串 → 内容条目 */
  private readonly chunks = new Map<string, OutputLogChunk>();

  /** 追加一条日志文本 */
  append(resourceKey: string, message: string): void {
    const chunk = this.chunks.get(resourceKey) ?? { text: '', bytes: 0 };
    chunk.text += message;
    chunk.bytes += logEncoder.encode(message).length;
    this.chunks.set(resourceKey, chunk);
  }

  /** 累计写入字节数（未写入返回 0） */
  getByteLength(resourceKey: string): number {
    return this.chunks.get(resourceKey)?.bytes ?? 0;
  }

  /** 读取指定字节偏移之后的文本（偏移落在消息边界，越界返回空串） */
  readFrom(resourceKey: string, byteOffset: number): string {
    const chunk = this.chunks.get(resourceKey);
    if (!chunk || byteOffset <= 0) {
      return chunk?.text ?? '';
    }
    const encoded = logEncoder.encode(chunk.text);
    return byteOffset >= encoded.length ? '' : logDecoder.decode(encoded.slice(byteOffset));
  }
}

/** 日志内容存储单例 */
let logStoreSingleton: IdeOutputLogStore | null = null;

/** 取日志内容存储单例（logger 覆盖与通道读取共用同一实例） */
export function getIdeOutputLogStore(): IdeOutputLogStore {
  if (!logStoreSingleton) {
    logStoreSingleton = new IdeOutputLogStore();
  }
  return logStoreSingleton;
}

/**
 * 扩展通道命名：`extension-output-<extensionId>-#<counter>-<label>`。
 * 计数器按扩展维度自增（官方 MainThreadOutputService.$register 相同）。
 */
export function extensionChannelId(extensionId: string, label: string): string {
  const counter = (extensionIdPool.get(extensionId) ?? 0) + 1;
  extensionIdPool.set(extensionId, counter);
  return `${EXTENSION_OUTPUT_PREFIX}-${extensionId}-#${counter}-${label}`;
}

/** 输出行时间戳前缀（HH:mm:ss.mmm） */
export function formatChannelTimestamp(date: Date): string {
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

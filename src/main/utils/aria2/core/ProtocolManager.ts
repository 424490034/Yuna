import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import { basename, extname, isAbsolute } from 'node:path';
import { app } from 'electron';
import is from 'electron-is';
import { aria2Logger } from '../../logger';
import { analyzeDownloadSource } from '../../../../shared/lib/download-source';

/** App Link 最大字节数 */
export const MAX_APP_LINK_BYTES = 64 * 1024;
/** 种子文件最大字节数 */
export const MAX_TORRENT_FILE_BYTES = 16 * 1024 * 1024;
/** 任务 GID 最大长度 */
export const MAX_TASK_GID_LENGTH = 1024;

import {
  applyProtocolRegistration,
  createElectronProtocolAdapter,
  readProtocolRegistration,
  PROTOCOL_SCHEMES,
  REPAIR_PROTOCOL_SCHEMES,
  type ProtocolActionResult,
  type ProtocolScheme,
} from './ProtocolRegistration';

export * from './ProtocolRegistration';

/** 下载中心导航键 */
export type ProtocolNavKey = 'downloads' | 'settings';

/** App Link 拒绝原因 */
export type AppLinkRejectReason =
  | 'invalidLink'
  | 'unsupportedRoute'
  | 'unsupportedParameters'
  | 'invalidSource'
  | 'retiredCommand';

/** App Link 解析结果 */
export type AppLinkIntent =
  | { kind: 'show' }
  | { kind: 'navigate'; navKey: ProtocolNavKey }
  | { kind: 'add'; url?: string }
  | { kind: 'task'; gid: string }
  | { kind: 'rejected'; reason: AppLinkRejectReason };

/** 系统入口事件 */
export type ProtocolIngress =
  | { kind: 'navigate'; navKey: ProtocolNavKey }
  | { kind: 'add'; mode: 'links' | 'torrent'; url?: string }
  | { kind: 'task'; gid: string }
  | { kind: 'torrent'; filePath: string }
  | { kind: 'rejected'; reason: string };

/** 种子预填负载 */
export interface TorrentPrefillPayload {
  /** 文件名 */
  name: string;
  /** 文件 Base64 */
  base64: string;
}

/** 旧版协议已退役命令 */
const RETIRED_COMMANDS = new Set([
  'pause-all-task',
  'resume-all-task',
  'reveal-in-folder',
]);

/** 创建拒绝结果 */
const rejected = (reason: AppLinkRejectReason): AppLinkIntent => ({
  kind: 'rejected',
  reason,
});

/** 判断是否包含控制字符 */
const hasControlCharacter = (value: string): boolean =>
  Array.from(value).some(
    (char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
  );

/** 解析 yuna:// App Link，不产生任何副作用 */
export const parseYunaDeepLink = (raw: string): AppLinkIntent => {
  if (
    typeof raw !== 'string' ||
    raw.length > MAX_APP_LINK_BYTES ||
    Buffer.byteLength(raw, 'utf8') > MAX_APP_LINK_BYTES ||
    /[\s\\]/u.test(raw) ||
    hasControlCharacter(raw)
  ) {
    return rejected('invalidLink');
  }

  // 原样解析路径，避免 URL 规范化把 .. 等危险段吃掉
  const parts =
    /^yuna:\/\/([a-z0-9-]*)((?:\/[^?#]*)?)(?:\?([^#]*))?$/i.exec(raw);
  if (!parts) {
    return rejected('invalidLink');
  }
  const command = parts[1].toLowerCase();
  const linkPath = parts[2];
  const query = parts[3] ?? '';

  try {
    decodeURIComponent(linkPath);
    decodeURIComponent(query);
  } catch {
    return rejected('invalidLink');
  }

  const params = new URLSearchParams(query);
  const keys = [...params.keys()];
  if (keys.length > 16 || new Set(keys).size !== keys.length) {
    return rejected('invalidLink');
  }

  if (command === 'task') {
    if (keys.length > 0) {
      return rejected('unsupportedParameters');
    }
    if (!/^\/[^/]+\/?$/.test(linkPath)) {
      return rejected('invalidLink');
    }
    const rawGid = linkPath.replace(/^\//, '').replace(/\/$/, '');
    let gid: string;
    try {
      gid = decodeURIComponent(rawGid);
    } catch {
      return rejected('invalidLink');
    }
    if (
      !gid ||
      gid.length > MAX_TASK_GID_LENGTH ||
      gid === '.' ||
      gid === '..' ||
      gid.includes('/') ||
      gid.includes('\\') ||
      /\s/u.test(gid) ||
      hasControlCharacter(gid)
    ) {
      return rejected('invalidLink');
    }
    return { kind: 'task', gid };
  }

  if (linkPath !== '' && linkPath !== '/') {
    return rejected('unsupportedRoute');
  }

  switch (command) {
    case '':
      return { kind: 'show' };
    case 'downloads':
    case 'settings':
      if (keys.length > 0) {
        return rejected('unsupportedParameters');
      }
      return { kind: 'navigate', navKey: command };
    case 'add': {
      if (keys.length !== 1 || keys[0] !== 'url') {
        return rejected('unsupportedParameters');
      }
      const source = analyzeDownloadSource(params.get('url') ?? '');
      return source.status === 'accepted'
        ? { kind: 'add', url: source.sourceUrl }
        : rejected('invalidSource');
    }
    default:
      return rejected('unsupportedRoute');
  }
};

/** 解析旧版 mo:// / motrix:// 链接，保留兼容行为 */
const parseLegacyAppLink = (raw: string): ProtocolIngress => {
  const match =
    /^(?:mo|motrix):\/\/([a-z0-9-]*)((?:\/[^?#]*)?)(?:\?([^#]*))?$/i.exec(
      raw,
    );
  if (!match) {
    return { kind: 'rejected', reason: 'invalidLink' };
  }
  const command = match[1].toLowerCase();
  const linkPath = match[2];
  const query = match[3] ?? '';
  if (linkPath !== '' && linkPath !== '/') {
    return { kind: 'rejected', reason: 'unsupportedRoute' };
  }
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(query);
  } catch {
    return { kind: 'rejected', reason: 'invalidLink' };
  }
  const keys = [...params.keys()];
  if (keys.length > 16 || new Set(keys).size !== keys.length) {
    return { kind: 'rejected', reason: 'invalidLink' };
  }
  if (RETIRED_COMMANDS.has(command)) {
    return { kind: 'rejected', reason: 'retiredCommand' };
  }
  switch (command) {
    case 'task-list':
      if (keys.some((key) => key !== 'status')) {
        return { kind: 'rejected', reason: 'unsupportedParameters' };
      }
      return { kind: 'navigate', navKey: 'downloads' };
    case 'new-task': {
      if (keys.some((key) => key !== 'uri')) {
        return { kind: 'rejected', reason: 'unsupportedParameters' };
      }
      const uri = params.get('uri');
      if (!uri) {
        return { kind: 'add', mode: 'links' };
      }
      const source = analyzeDownloadSource(uri);
      return source.status === 'accepted'
        ? { kind: 'add', mode: 'links', url: source.sourceUrl }
        : { kind: 'rejected', reason: 'invalidSource' };
    }
    case 'new-bt-task':
      if (keys.length > 0) {
        return { kind: 'rejected', reason: 'unsupportedParameters' };
      }
      return { kind: 'add', mode: 'torrent' };
    case 'preferences':
    case 'about':
      if (keys.length > 0) {
        return { kind: 'rejected', reason: 'unsupportedParameters' };
      }
      return { kind: 'navigate', navKey: 'settings' };
    default:
      return { kind: 'rejected', reason: 'unsupportedRoute' };
  }
};

/** 将 App Link 解析结果转换为系统入口事件 */
const toIngress = (intent: AppLinkIntent): ProtocolIngress => {
  switch (intent.kind) {
    case 'show':
      return { kind: 'navigate', navKey: 'downloads' };
    case 'navigate':
      return { kind: 'navigate', navKey: intent.navKey };
    case 'add':
      return { kind: 'add', mode: 'links', url: intent.url };
    case 'task':
      return { kind: 'task', gid: intent.gid };
    default:
      return { kind: 'rejected', reason: intent.reason };
  }
};

/** 解析外部协议/命令行入口，未知协议返回 null */
export const resolveProtocolIngress = (
  raw: string,
): ProtocolIngress | null => {
  if (!raw) {
    return null;
  }
  const lower = raw.toLowerCase();
  if (lower.startsWith('yuna:')) {
    return toIngress(parseYunaDeepLink(raw));
  }
  if (lower.startsWith('mo:') || lower.startsWith('motrix:')) {
    return parseLegacyAppLink(raw);
  }
  if (
    lower.startsWith('magnet:') ||
    lower.startsWith('http:') ||
    lower.startsWith('https:') ||
    lower.startsWith('ftp:')
  ) {
    const source = analyzeDownloadSource(raw);
    return source.status === 'accepted'
      ? { kind: 'add', mode: 'links', url: source.sourceUrl }
      : { kind: 'rejected', reason: source.diagnostic.reason };
  }
  return null;
};

/** 判断是否为可接受的种子文件路径 */
export const isTorrentFilePath = (filePath: string): boolean =>
  Boolean(filePath) &&
  !hasControlCharacter(filePath) &&
  isAbsolute(filePath) &&
  extname(filePath).toLowerCase() === '.torrent';

/** 读取种子文件为预填负载，路径仅来自用户明确打开的文件 */
export const readTorrentFilePayload = async (
  filePath: string,
): Promise<TorrentPrefillPayload | null> => {
  if (!isTorrentFilePath(filePath)) {
    return null;
  }
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size > MAX_TORRENT_FILE_BYTES) {
    return null;
  }
  const data = await fs.readFile(filePath);
  return { name: basename(filePath), base64: data.toString('base64') };
};

/** 单实例系统入口队列，保证事件按到达顺序消费 */
export class ProtocolIngressQueue {
  /** 待消费事件 */
  private pending: ProtocolIngress[] = [];
  /** 消费函数，未就绪时为空 */
  private consumer: ((item: ProtocolIngress) => Promise<void> | void) | null =
    null;
  /** 当前消费 Promise */
  private drainPromise: Promise<void> | null = null;

  /** 入队单条事件 */
  push(item: ProtocolIngress): void {
    this.pending.push(item);
    if (this.consumer) {
      void this.ensureDrain();
    }
  }

  /** 解析并入队协议链接 */
  pushRaw(raw: string): void {
    const item = resolveProtocolIngress(raw);
    if (item) {
      this.push(item);
    }
  }

  /** 入队种子文件 */
  pushTorrentFile(filePath: string): void {
    if (isTorrentFilePath(filePath)) {
      this.push({ kind: 'torrent', filePath });
    }
  }

  /** 设置或清除消费函数 */
  setConsumer(
    consumer: ((item: ProtocolIngress) => Promise<void> | void) | null,
  ): void {
    this.consumer = consumer;
    if (consumer && this.pending.length > 0) {
      void this.ensureDrain();
    }
  }

  /** 当前待消费数量 */
  get size(): number {
    return this.pending.length;
  }

  /** 等待当前队列清空 */
  whenIdle(): Promise<void> {
    return this.drainPromise ?? Promise.resolve();
  }

  /** 启动消费循环 */
  private ensureDrain(): Promise<void> {
    if (!this.drainPromise) {
      this.drainPromise = this.drain().finally(() => {
        this.drainPromise = null;
        if (this.consumer && this.pending.length > 0) {
          void this.ensureDrain();
        }
      });
    }
    return this.drainPromise;
  }

  /** 串行消费事件 */
  private async drain(): Promise<void> {
    while (this.consumer && this.pending.length > 0) {
      const item = this.pending.shift() as ProtocolIngress;
      try {
        await this.consumer(item);
      } catch (error) {
        aria2Logger.warn('[Yuna-Aria2] protocol ingress failed:', error);
      }
    }
  }
}

/**
 * 协议管理器
 * 注册自定义协议并保留旧版事件接口
 */
export default class ProtocolManager extends EventEmitter {
  /** 构造选项 */
  options: Record<string, unknown>;
  /** 协议启用状态 */
  protocols: Record<string, boolean>;

  /**
   * 构造函数
   * @param options 包含协议启用状态的选项
   */
  constructor(options: { protocols?: Record<string, boolean> } = {}) {
    super();
    this.options = options;
    this.protocols = {
      yuna: true,
      mo: true,
      motrix: true,
      magnet: true,
      ...options.protocols,
    };
    this.init();
  }

  /** 初始化协议注册 */
  init(): void {
    this.setup(this.protocols);
  }

  /**
   * 注册或移除协议客户端
   * @param protocols 协议启用状态
   */
  setup(protocols: Record<string, boolean> = {}): void {
    if (is.dev() || is.mas()) {
      return;
    }
    Object.keys(protocols).forEach((protocol) => {
      if (protocols[protocol]) {
        if (!app.isDefaultProtocolClient(protocol)) {
          app.setAsDefaultProtocolClient(protocol);
        }
      } else {
        app.removeAsDefaultProtocolClient(protocol);
      }
    });
  }

  /**
   * 注册或取消协议，供修复入口复用
   * @param schemes 目标协议
   * @param enabled 是否注册
   * @returns 操作结果
   */
  static applyProtocols(
    schemes: readonly ProtocolScheme[] = REPAIR_PROTOCOL_SCHEMES,
    enabled = true,
  ): ProtocolActionResult {
    return applyProtocolRegistration({
      schemes,
      enabled,
      adapter: createElectronProtocolAdapter(),
    });
  }

  /**
   * 读取协议注册状态
   * @param schemes 目标协议
   * @returns 各协议状态
   */
  static readProtocolState(
    schemes: readonly ProtocolScheme[] = PROTOCOL_SCHEMES,
  ): Record<ProtocolScheme, boolean | null> {
    return readProtocolRegistration(schemes);
  }

  /**
   * 旧版入口：解析协议并发出兼容事件
   * @param url 协议链接
   */
  handle(url: string): void {
    aria2Logger.info('[Yuna-Aria2] protocol url received');
    const ingress = resolveProtocolIngress(url);
    if (!ingress) {
      return;
    }
    if (ingress.kind === 'add') {
      if (ingress.url) {
        this.emit('new-task', ingress.url);
      } else {
        this.emit(
          'command',
          ingress.mode === 'torrent'
            ? 'application:new-bt-task'
            : 'application:new-task',
        );
      }
      return;
    }
    if (ingress.kind === 'navigate') {
      this.emit(
        'command',
        ingress.navKey === 'settings'
          ? 'application:preferences'
          : 'application:task-list',
      );
      return;
    }
    if (ingress.kind === 'task') {
      this.emit('command', 'application:task-list');
    }
  }
}

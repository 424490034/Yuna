import crypto from 'node:crypto';
import { readClientsFile, writeClientsFile } from './clientStoreFile';
import type { BridgeBrowser, StoredTrustedClient, TrustedClientInfo } from './types';

/** 新增客户端参数 */
export interface AddClientInput {
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 扩展 ID */
  extensionId: string;
  /** 安装标识 */
  installationId: string;
  /** 已验证来源 */
  origin: string;
}

/** 令牌存储配置 */
export interface TrustedClientStoreOptions {
  /** 存储文件路径 */
  filePath: string;
  /** 时钟 */
  now?: () => number;
  /** 客户端 ID 工厂 */
  createId?: () => string;
  /** 令牌工厂 */
  createToken?: () => string;
}

/**
 * 可信客户端存储
 * 只持久化令牌摘要，令牌明文仅在配对批准时返回一次
 */
export class TrustedClientStore {
  private readonly filePath: string;
  private readonly now: () => number;
  private readonly createId: () => string;
  private readonly createToken: () => string;
  private clients: StoredTrustedClient[] = [];
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: TrustedClientStoreOptions) {
    this.filePath = options.filePath;
    this.now = options.now ?? Date.now;
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.createToken = options.createToken ?? (() => crypto.randomBytes(32).toString('base64url'));
  }

  /**
   * 读取存储文件
   */
  async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.clients = await readClientsFile(this.filePath);
    this.loaded = true;
  }

  /**
   * 列出未撤销客户端
   * @returns 客户端视图列表
   */
  list(): TrustedClientInfo[] {
    return this.clients
      .filter((client) => client.revokedAt === undefined)
      .map((client) => this.toInfo(client));
  }

  /**
   * 按客户端标识查找
   * @param clientId 客户端标识
   * @returns 客户端记录
   */
  findById(clientId: string): StoredTrustedClient | undefined {
    return this.clients.find(
      (client) => client.id === clientId && client.revokedAt === undefined,
    );
  }

  /**
   * 按令牌查找客户端
   * @param token 令牌明文
   * @returns 客户端记录
   */
  findByToken(token: string): StoredTrustedClient | undefined {
    if (!token) {
      return undefined;
    }
    const digest = this.hashToken(token);
    return this.clients.find(
      (client) =>
        client.revokedAt === undefined &&
        this.safeEqual(client.tokenHash, digest),
    );
  }

  /**
   * 新增可信客户端
   * @param input 客户端信息
   * @returns 客户端记录与一次性令牌
   */
  async add(input: AddClientInput): Promise<{
    client: TrustedClientInfo;
    token: string;
  }> {
    const token = this.createToken();
    const timestamp = this.now();
    const client: StoredTrustedClient = {
      id: this.createId(),
      browser: input.browser,
      extensionId: input.extensionId,
      installationId: input.installationId,
      origin: input.origin,
      tokenHash: this.hashToken(token),
      createdAt: timestamp,
      lastSeenAt: timestamp,
    };
    this.clients.push(client);
    await this.persist();
    return { client: this.toInfo(client), token };
  }

  /**
   * 更新最近活跃时间
   * @param clientId 客户端标识
   */
  async touch(clientId: string): Promise<void> {
    const client = this.clients.find(
      (item) => item.id === clientId && item.revokedAt === undefined,
    );
    if (!client) {
      return;
    }
    client.lastSeenAt = this.now();
    await this.persist();
  }

  /**
   * 撤销客户端
   * @param clientId 客户端标识
   * @returns 是否撤销成功
   */
  async revoke(clientId: string): Promise<boolean> {
    const client = this.clients.find(
      (item) => item.id === clientId && item.revokedAt === undefined,
    );
    if (!client) {
      return false;
    }
    client.revokedAt = this.now();
    await this.persist();
    return true;
  }

  /**
   * 撤销全部客户端
   */
  async revokeAll(): Promise<void> {
    const timestamp = this.now();
    this.clients.forEach((client) => {
      client.revokedAt = client.revokedAt ?? timestamp;
    });
    await this.persist();
  }

  /**
   * 获取存储文件路径
   * @returns 文件路径
   */
  getFilePath(): string {
    return this.filePath;
  }

  /**
   * 转换为对外视图
   * @param client 存储记录
   * @returns 客户端视图
   */
  private toInfo(client: StoredTrustedClient): TrustedClientInfo {
    return {
      id: client.id,
      browser: client.browser,
      extensionId: client.extensionId,
      installationId: client.installationId,
      origin: client.origin,
      createdAt: client.createdAt,
      lastSeenAt: client.lastSeenAt,
      connected: false,
    };
  }

  /**
   * 计算令牌摘要
   * @param token 令牌明文
   * @returns 摘要
   */
  private hashToken(token: string): string {
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
  }

  /**
   * 常量时间比较摘要
   * @param left 左侧摘要
   * @param right 右侧摘要
   * @returns 是否一致
   */
  private safeEqual(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left, 'hex');
    const rightBuffer = Buffer.from(right, 'hex');
    return (
      leftBuffer.length === rightBuffer.length &&
      crypto.timingSafeEqual(leftBuffer, rightBuffer)
    );
  }

  /**
   * 持久化存储
   */
  private async persist(): Promise<void> {
    this.writeQueue = this.writeQueue.then(() =>
      writeClientsFile(this.filePath, this.clients),
    );
    await this.writeQueue;
  }
}

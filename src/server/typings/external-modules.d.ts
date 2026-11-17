declare module 'default-gateway' {
  /** 默认网关信息 */
  interface DefaultGateway {
    /** 网关地址 */
    gateway: string;
    /** 网络接口 */
    interface: string;
  }

  /**
   * 检测 IPv4 默认网关
   * @returns 默认网关
   */
  export function v4(): Promise<DefaultGateway>;
}

declare module 'semver' {
  /** 校验版本号 */
  export function valid(version: string): string | null;
  /** 校验版本范围 */
  export function validRange(range: string): string | null;
  /** 判断版本是否满足范围 */
  export function satisfies(
    version: string,
    range: string,
    options?: { includePrerelease?: boolean },
  ): boolean;
  /** 判断版本是否大于 */
  export function gt(left: string, right: string): boolean;
  /** 判断版本是否小于 */
  export function lt(left: string, right: string): boolean;
  /** 判断版本是否大于等于 */
  export function gte(left: string, right: string): boolean;
  /** 判断版本是否小于等于 */
  export function lte(left: string, right: string): boolean;

  /** 默认导出 */
  const semver: {
    valid: typeof valid;
    validRange: typeof validRange;
    satisfies: typeof satisfies;
    gt: typeof gt;
    lt: typeof lt;
    gte: typeof gte;
    lte: typeof lte;
  };
  export default semver;
}

declare module 'yauzl' {
  import type { Readable } from 'node:stream';

  /** ZIP 条目 */
  export interface Entry {
    /** 文件名 */
    fileName: string;
    /** 通用标志位 */
    generalPurposeBitFlag: number;
    /** 外部文件属性 */
    externalFileAttributes: number;
    /** 解压后大小 */
    uncompressedSize: number;
  }

  /** ZIP 文件句柄 */
  export interface ZipFile {
    /** 打开条目流 */
    openReadStream(
      entry: Entry,
      callback: (error: Error | null, stream: Readable) => void,
    ): void;
    /** 监听错误 */
    on(event: 'error', listener: (error: Error) => void): this;
    /** 监听结束 */
    on(event: 'end', listener: () => void): this;
    /** 监听条目 */
    on(event: 'entry', listener: (entry: Entry) => void): this;
    /** 读取下一个条目 */
    readEntry(): void;
    /** 关闭句柄 */
    close(): void;
  }

  /** 从 Buffer 打开 ZIP */
  export function fromBuffer(
    buffer: Buffer,
    options: { lazyEntries?: boolean },
    callback: (error: Error | null, zipFile?: ZipFile) => void,
  ): void;
}

declare module '@motrix/nat-api' {
  /** nat-api 配置 */
  interface NatApiOptions {
    /** 是否自动更新映射 */
    autoUpdate?: boolean;
    /** 映射 TTL（秒） */
    ttl?: number;
    /** 指定网关 */
    gateway?: string | null;
    /** 是否启用 NAT-PMP */
    enablePMP?: boolean;
  }

  /** nat-api 客户端 */
  export default class NatApi {
    /**
     * 创建客户端
     * @param options 客户端配置
     */
    constructor(options?: NatApiOptions);
  }
}

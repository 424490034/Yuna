import NatAPI from '@motrix/nat-api';
import { aria2Logger } from '../../logger';

type NatClientError = {
  message: string;
};

type NatClient = {
  map: (port: number, callback: (err?: NatClientError) => void) => void;
  unmap: (port: number, callback: (err?: NatClientError) => void) => void;
  destroy: (callback: () => void) => void;
};

/** UPnP客户端实例 */
let client: NatClient | null = null;
/** 端口映射状态记录 */
const mappingStatus: Record<number, boolean> = {};
/** 最近一次映射错误 */
let lastError = '';
/** 最近一次映射尝试时间 */
let lastAttemptAt = 0;

/**
 * UPnP端口映射管理器
 * 负责管理路由器的UPnP端口映射，用于NAT穿透
 * 允许外部网络访问内网的Aria2服务端口
 */
export default class UPnPManager {
  /** 管理器配置选项 */
  options: Record<string, unknown>;

  /**
   * 构造函数
   * @param options 配置选项
   */
  constructor(options = {}) {
    this.options = {
      ...options,
    };
  }

  /**
   * 初始化UPnP客户端
   * 如果客户端已存在则跳过初始化
   */
  init() {
    if (client) {
      return;
    }

    // 创建NAT API客户端，启用自动更新
    client = new NatAPI({
      autoUpdate: true,
    }) as NatClient;
  }

  /**
   * 映射端口到外网
   * @param port 要映射的端口号
   * @returns Promise，映射成功时resolve，失败时reject
   */
  map(port: number) {
    this.init();
    lastAttemptAt = Date.now();

    return new Promise((resolve, reject) => {
      aria2Logger.info('[Yuna-Aria2] UPnPManager port mapping: ', port);
      if (!port) {
        reject(new Error('[Yuna-Aria2] port was not specified'));
        return;
      }

      try {
        // 执行端口映射
        client?.map(port, (err) => {
          if (err) {
            lastError = err.message;
            aria2Logger.warn(
              `[Yuna-Aria2] UPnPManager map ${port} failed, error: `,
              err.message,
            );
            reject(err.message);
            return;
          }

          // 记录映射状态
          lastError = '';
          mappingStatus[port] = true;
          aria2Logger.info(
            `[Yuna-Aria2] UPnPManager port ${port} mapping succeeded`,
          );
          resolve(undefined);
        });
      } catch (err) {
        reject((err as Error).message);
      }
    });
  }

  /**
   * 取消端口映射
   * @param port 要取消映射的端口号
   * @returns Promise，取消映射成功时resolve，失败时reject
   */
  unmap(port: number) {
    this.init();
    lastAttemptAt = Date.now();

    return new Promise((resolve, reject) => {
      aria2Logger.info('[Yuna-Aria2] UPnPManager port unmapping: ', port);
      if (!port) {
        reject(new Error('[Yuna-Aria2] port was not specified'));
        return;
      }

      // 如果端口未映射，直接返回成功
      if (!mappingStatus[port]) {
        resolve(undefined);
        return;
      }

      try {
        // 执行端口取消映射
        client?.unmap(port, (err) => {
          if (err) {
            aria2Logger.warn(
              `[Yuna-Aria2] UPnPManager unmap ${port} failed, error: `,
              err,
            );
            reject(err.message);
            return;
          }

          aria2Logger.info(
            `[Yuna-Aria2] UPnPManager port ${port} unmapping succeeded`,
          );
          // 更新映射状态
          mappingStatus[port] = false;
          resolve(undefined);
        });
      } catch (err) {
        reject((err as Error).message);
      }
    });
  }

  /**
   * 获取端口映射状态
   * @returns 客户端状态、端口映射与最近错误
   */
  getStatus() {
    return {
      clientActive: client !== null,
      mappings: { ...mappingStatus },
      lastError,
      lastAttemptAt,
    };
  }

  /**
   * 关闭UPnP客户端
   * 销毁客户端实例并清理资源
   */
  closeClient() {
    if (!client) {
      return;
    }

    try {
      // 销毁客户端实例
      client.destroy(() => {
        client = null;
        Object.keys(mappingStatus).forEach((key) => {
          delete mappingStatus[Number(key)];
        });
      });
    } catch (err) {
      aria2Logger.warn('[Yuna-Aria2] close UPnP client fail', err);
    }
  }
}

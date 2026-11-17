import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DOWNLOAD_BRIDGE_HOST,
  DOWNLOAD_BRIDGE_PORTS,
  DOWNLOAD_BRIDGE_WS_PROTOCOL,
} from './constants';
import { createBridgeAuthenticator } from './bridgeAuth';
import {
  createBridgeSubmissionService,
  type BridgeSubmissionService,
} from './bridgeSubmission';
import { createBridgeHttpApp } from './bridgeHttp';
import type { BridgeTaskController } from './bridgeTasks';
import { BridgeConnectionRegistry } from './connectionRegistry';
import type { DownloadSubmitter } from './downloadSubmit';
import { BridgeError } from './errors';
import type { MdxpEngineStatus } from './mdxpTypes';
import type { PairingService } from './pairingService';
import type { TrustedClientStore } from './tokenStore';
import { DOWNLOAD_BRIDGE_PROTOCOL_VERSION } from './types';
import type {
  BridgeHealthInfo,
  ClientsListResult,
  DownloadSubmitResult,
  PairStartResult,
  PairStatusResult,
  StoredTrustedClient,
} from './types';
import { attachBridgeWebSocket } from './wsBridge';

/** 桥接服务配置 */
export interface DownloadBridgeServerOptions {
  /** 可信客户端存储 */
  store: TrustedClientStore;
  /** 配对服务 */
  pairing: PairingService;
  /** 下载提交器 */
  submitter: DownloadSubmitter;
  /** Optional local task controller */
  tasks?: BridgeTaskController;
  /** 候选端口 */
  ports?: readonly number[];
  /** 时钟 */
  now?: () => number;
  /** 获取引擎状态 */
  getEngineStatus?: () => Promise<MdxpEngineStatus> | MdxpEngineStatus;
}

/**
 * 本地下载桥服务
 * 对外提供回环 HTTP 与 WebSocket，仅接受已配对扩展
 */
export class DownloadBridgeServer {
  private readonly store: TrustedClientStore;
  private readonly pairing: PairingService;
  private readonly ports: readonly number[];
  private readonly connections = new BridgeConnectionRegistry();
  private readonly submission: BridgeSubmissionService;
  private readonly tasks: BridgeTaskController | undefined;
  private readonly getEngineStatus:
    | (() => Promise<MdxpEngineStatus> | MdxpEngineStatus)
    | undefined;
  private httpServer: http.Server | null = null;
  private detachWebSocket: (() => void) | null = null;
  private port: number | null = null;

  constructor(options: DownloadBridgeServerOptions) {
    this.store = options.store;
    this.pairing = options.pairing;
    this.ports = options.ports ?? DOWNLOAD_BRIDGE_PORTS;
    this.tasks = options.tasks;
    this.getEngineStatus = options.getEngineStatus;
    this.submission = createBridgeSubmissionService({
      submitter: options.submitter,
      store: options.store,
      now: options.now,
    });
  }

  /**
   * 启动桥接服务
   */
  async start(): Promise<void> {
    if (this.httpServer) {
      return;
    }
    await this.store.load();
    const app = createBridgeHttpApp({
      pairing: this.pairing,
      authenticator: createBridgeAuthenticator(this.store),
      submission: this.submission,
      tasks: this.tasks,
      getPort: () => this.port,
      getHealth: () => this.getHealth(),
      getPairingPhase: () => this.pairing.getPhase(),
      getEngineStatus: this.getEngineStatus,
    });
    for (const candidate of [...this.ports, 0]) {
      const server = http.createServer(app);
      const listened = await this.tryListen(server, candidate);
      if (!listened) {
        server.close();
        continue;
      }
      this.httpServer = server;
      this.port = (server.address() as AddressInfo).port;
      this.detachWebSocket = attachBridgeWebSocket({
        server,
        store: this.store,
        registry: this.connections,
        getPort: () => this.port,
        submit: (client, payload) => this.submission.submit(client, payload),
      });
      return;
    }
    throw new BridgeError('bridge-unavailable', '本地桥无法监听端口', 500);
  }

  /**
   * 停止桥接服务
   */
  async stop(): Promise<void> {
    this.connections.closeAll();
    this.detachWebSocket?.();
    this.detachWebSocket = null;
    const server = this.httpServer;
    this.httpServer = null;
    this.port = null;
    if (!server) {
      return;
    }
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  /**
   * 请求所有已连接的扩展重载自身（用于扩展文件升级后让 Chrome 立即加载新版本）
   * @returns 实际发送的连接数
   */
  reloadExtensions(): number {
    return this.connections.sendToAll({ type: 'reload' });
  }

  /**
   * 创建配对会话
   * @returns 配对码
   */
  startPairing(): PairStartResult {
    return this.pairing.createPairing();
  }

  /**
   * 读取配对状态
   * @param pairId 配对会话 ID
   * @returns 状态
   */
  async getPairStatus(pairId?: string): Promise<PairStatusResult | null> {
    return this.pairing.getAppStatus(pairId);
  }

  /**
   * 批准或拒绝配对
   * @param pairId 配对会话 ID
   * @param approve 是否批准
   * @returns 状态
   */
  async decidePair(pairId: string, approve: boolean): Promise<PairStatusResult> {
    return this.pairing.decide(pairId, approve);
  }

  /**
   * 撤销可信客户端
   * @param clientId 客户端标识
   */
  async revokeClient(clientId: string): Promise<boolean> {
    const revoked = await this.pairing.revokeClient(clientId);
    if (revoked) {
      this.connections.closeClient(clientId, 'revoked');
    }
    return revoked;
  }

  /**
   * 列出客户端
   * @returns 客户端与桥接状态
   */
  listClients(): ClientsListResult {
    const connected = this.connections.connectedIds();
    return {
      clients: this.store.list().map((client) => ({
        ...client,
        connected: connected.has(client.id),
      })),
      bridge: this.getHealth(),
    };
  }

  /**
   * 读取桥接状态
   * @returns 健康信息
   */
  getHealth(): BridgeHealthInfo {
    const port = this.port;
    return {
      running: this.httpServer !== null,
      port,
      address: port ? `http://${DOWNLOAD_BRIDGE_HOST}:${port}` : null,
      wsUrl: port ? `ws://${DOWNLOAD_BRIDGE_HOST}:${port}/ws` : null,
      protocolVersion: DOWNLOAD_BRIDGE_PROTOCOL_VERSION,
      clientCount: this.store.list().length,
      connectedCount: this.connections.size(),
    };
  }

  /**
   * 读取当前配对阶段
   * @returns 配对阶段
   */
  getPairingPhase(): ReturnType<PairingService['getPhase']> {
    return this.pairing.getPhase();
  }

  /**
   * 提交下载任务
   * @param client 已认证客户端
   * @param payload 扩展提交内容
   * @returns 任务结果
   */
  async submitDownload(
    client: StoredTrustedClient,
    payload: Record<string, unknown>,
  ): Promise<DownloadSubmitResult> {
    return this.submission.submit(client, payload);
  }

  /**
   * 尝试监听端口
   * @param server HTTP 服务
   * @param port 端口
   * @returns 是否成功
   */
  private async tryListen(server: http.Server, port: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const onError = (): void => {
        server.off('listening', onListening);
        resolve(false);
      };
      const onListening = (): void => {
        server.off('error', onError);
        resolve(true);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, DOWNLOAD_BRIDGE_HOST);
    });
  }
}

/**
 * 生成 WebSocket 地址说明
 * @returns 子协议说明
 */
export const getBridgeProtocol = (): string => DOWNLOAD_BRIDGE_WS_PROTOCOL;

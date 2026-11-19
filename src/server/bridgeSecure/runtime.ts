// 远程扩展桥运行时：加载凭证、挂载 WSS 与维护活动连接

import type { IncomingMessage, Server } from 'node:http';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { CredentialStore } from '../../shared/secureBridge';
import type { DownloadCore, ServerConfig } from '../core/types';
import { createMdxpHandlers } from '../mdxp/handlers';
import type { MdxpHandlers } from '../mdxp/handlers';
import { logWarn } from '../logger';
import { evaluateBridgeUpgrade } from './admission';
import { ExtensionAttestationVerifier } from './attestation';
import type { ExtensionAttestationStatus } from './attestationPolicy';
import {
  handleBridgeConnection,
  type LiveConnectionInfo,
} from './connectionHandler';
import { NonceService } from './nonceService';
import type { NonceIssueResult } from './nonceService';
import { PairingCodeService } from './pairingCodeService';
import type { PairingCodeCreateResult } from './pairingCodeService';
import {
  BRIDGE_SUBPROTOCOL,
  MAX_WS_PAYLOAD_BYTES,
} from './protocol';
import { loadInstanceId } from './runtimeInstance';
import type {
  BridgeCredentialSnapshot,
  BridgeStatusSnapshot,
} from './runtimeTypes';
import { BridgeUpgradeRateLimiter } from './upgradeRateLimiter';

export type {
  BridgeCredentialSnapshot,
  BridgeStatusSnapshot,
} from './runtimeTypes';

/** 运行时创建选项 */
export interface BridgeRuntimeOptions {
  /** 服务配置 */
  config: ServerConfig;
  /** 下载核心 */
  core: DownloadCore;
}

/** 远程扩展桥运行时 */
export class BridgeRuntime {
  private readonly nonceService = new NonceService();
  private readonly pairingCodes = new PairingCodeService();
  private readonly upgradeLimiter = new BridgeUpgradeRateLimiter();
  private readonly attestation: ExtensionAttestationVerifier;
  private readonly handlers: MdxpHandlers;
  private readonly live = new Map<WebSocket, LiveConnectionInfo>();
  private wss: WebSocketServer | null = null;
  private httpServer: Server | null = null;
  private upgradeListener: ((
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => void) | null = null;

  constructor(
    readonly config: ServerConfig,
    core: DownloadCore,
    readonly instanceId: string,
    readonly credentials: CredentialStore,
  ) {
    this.attestation = new ExtensionAttestationVerifier({
      policy: config.remoteExtensionAttestation,
      audit: (event) => {
        logWarn('远程扩展 attestation 校验失败', {
          origin: event.origin,
          extensionId: event.extensionId,
          keyId: event.keyId,
          algorithm: event.algorithm,
          reason: event.reason,
        });
      },
    });
    this.handlers = createMdxpHandlers({ core, config });
  }

  /** 操作员创建配对码 */
  createPairingCode(): PairingCodeCreateResult {
    return this.pairingCodes.create();
  }

  /** 为公开路由签发一次性 nonce */
  issueNonce(): NonceIssueResult {
    const issued = this.nonceService.issue();
    if (issued.ok) {
      this.attestation.trackNonce(issued.nonce);
    }
    return issued;
  }

  /** 状态快照，禁止包含密钥与配对码 */
  status(): BridgeStatusSnapshot {
    return {
      enabled: true,
      publicUrl: this.config.remoteExtensionPublicUrl || null,
      instanceId: this.instanceId,
      credentials: this.credentials.list().length,
      pendingPairingCodes: this.pairingCodes.pendingCount(),
      liveConnections: this.live.size,
      attestation: this.attestation.status(),
    };
  }

  /** 公开的 attestation 需求状态，不包含密钥信息 */
  attestationDiscovery(): Pick<
    ExtensionAttestationStatus,
    'enabled' | 'required' | 'algorithms'
  > {
    const status = this.attestation.status();
    return {
      enabled: status.enabled,
      required: status.required,
      algorithms: status.algorithms,
    };
  }

  /** 凭证快照，不包含交互密钥 */
  listCredentials(): BridgeCredentialSnapshot[] {
    return this.credentials.list().map((credential) => ({
      credentialId: credential.credentialId,
      browser: credential.principal.browser,
      verifiedOrigin: credential.principal.verifiedOrigin,
      installationId: credential.principal.installationId,
      state: credential.state,
      createdAt: credential.createdAt,
      committedAt: credential.committedAt,
    }));
  }

  /** 撤销凭证并断开其活动连接 */
  async revokeCredential(credentialId: string): Promise<boolean> {
    const removed = await this.credentials.revoke(credentialId);
    if (!removed) {
      return false;
    }
    for (const [socket, info] of this.live) {
      if (info.credentialId === credentialId) {
        this.live.delete(socket);
        socket.close(1008, 'credential-revoked');
      }
    }
    return true;
  }

  /** 在 HTTP/HTTPS 服务器上挂载 WSS */
  attach(server: Server): void {
    if (this.wss !== null) {
      throw new Error('桥接服务已挂载');
    }
    const wss = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
      handleProtocols: (protocols) =>
        protocols.has(BRIDGE_SUBPROTOCOL) ? BRIDGE_SUBPROTOCOL : false,
    });
    const listener = (
      req: IncomingMessage,
      socket: Duplex,
      head: Buffer,
    ): void => {
      // 升级预认证限流只信任 socket 地址，忽略可伪造的转发头
      const verdict = this.upgradeLimiter.check(req.socket.remoteAddress);
      if (!verdict.allowed) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil(verdict.retryAfterMs / 1000),
        );
        socket.write(
          `HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${retryAfterSeconds}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
        );
        socket.destroy();
        return;
      }
      const admission = evaluateBridgeUpgrade(
        req,
        this.config,
        this.nonceService,
      );
      if (!admission.ok) {
        socket.write(
          `HTTP/1.1 ${admission.status} Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
        );
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        handleBridgeConnection({
          ws,
          admission,
          instanceId: this.instanceId,
          credentials: this.credentials,
          pairingCodes: this.pairingCodes,
          attestation: this.attestation,
          handlers: this.handlers,
          live: this.live,
        });
      });
    };
    server.on('upgrade', listener);
    this.wss = wss;
    this.httpServer = server;
    this.upgradeListener = listener;
  }

  /** 关闭所有连接与 WSS */
  close(): void {
    if (this.httpServer !== null && this.upgradeListener !== null) {
      this.httpServer.off('upgrade', this.upgradeListener);
    }
    for (const socket of this.wss?.clients ?? []) {
      socket.terminate();
    }
    this.live.clear();
    this.wss?.close();
    this.wss = null;
    this.httpServer = null;
    this.upgradeListener = null;
  }
}

/**
 * 创建桥运行时，未启用时返回 null
 * @param options 创建选项
 * @returns 运行时或 null
 */
export const createBridgeRuntime = async (
  options: BridgeRuntimeOptions,
): Promise<BridgeRuntime | null> => {
  if (!options.config.remoteExtensionEnabled) {
    return null;
  }
  const directory = options.config.bridgeDataDir;
  const instanceId = await loadInstanceId(directory);
  const credentials = await CredentialStore.load(
    join(directory, 'credentials.json'),
  );
  return new BridgeRuntime(
    options.config,
    options.core,
    instanceId,
    credentials,
  );
};

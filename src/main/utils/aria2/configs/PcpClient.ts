import { randomBytes } from 'node:crypto';
import { createSocket, type Socket } from 'node:dgram';
import { v4 as defaultGatewayV4 } from 'default-gateway';
import {
  PCP_PROTOCOL_TCP,
  PCP_PROTOCOL_UDP,
  PCP_SERVER_PORT,
  buildPcpMapRequest,
  parsePcpMapResponse,
} from './pcpProtocol';
import type { PcpMapResponse } from './pcpProtocol';

/** PCP 客户端选项 */
export interface PcpClientOptions {
  /** 指定网关；为空时自动探测 */
  gateway?: string;
  /** 单次请求超时（毫秒） */
  timeoutMs?: number;
  /** 请求重试次数 */
  retries?: number;
}

/** 已建立的映射 */
interface PcpMapping {
  /** 网关 */
  gateway: string;
  /** 客户端地址 */
  clientIp: string;
  /** TCP 映射 */
  tcp: PcpMapResponse & { nonce: Buffer };
  /** UDP 映射 */
  udp: PcpMapResponse & { nonce: Buffer } | null;
}

/** PCP 映射结果 */
export interface PcpMapResult {
  /** 外部地址 */
  externalIp: string;
  /** 外部端口 */
  externalPort: number;
  /** 生命周期（秒） */
  lifetime: number;
}

/**
 * PCP 端口映射客户端
 * 仅在用户显式选择 PCP 时启用，避免影响现有 UPnP/NAT-PMP 链路
 */
export class PcpClient {
  /** 已建立的映射 */
  private readonly mappings = new Map<number, PcpMapping>();
  /** 缓存网关 */
  private gateway: string | null = null;

  constructor(private readonly options: PcpClientOptions = {}) {}

  /** 创建 TCP + UDP 映射 */
  async map(port: number, ttl: number): Promise<PcpMapResult> {
    const gateway = await this.resolveGateway();
    const clientIp = await this.resolveClientIp(gateway);
    const tcp = await this.sendMap(
      gateway,
      clientIp,
      PCP_PROTOCOL_TCP,
      port,
      ttl,
    );
    const udp = await this.sendMap(
      gateway,
      clientIp,
      PCP_PROTOCOL_UDP,
      port,
      ttl,
    ).catch(() => null);
    this.mappings.set(port, { gateway, clientIp, tcp, udp });
    return {
      externalIp: tcp.externalIp,
      externalPort: tcp.externalPort,
      lifetime: tcp.lifetime,
    };
  }

  /** 删除端口映射 */
  async unmap(port: number): Promise<void> {
    const mapping = this.mappings.get(port);
    if (!mapping) {
      return;
    }
    const requests = [
      this.sendMap(
        mapping.gateway,
        mapping.clientIp,
        PCP_PROTOCOL_TCP,
        port,
        0,
        mapping.tcp.nonce,
      ),
    ];
    if (mapping.udp) {
      requests.push(
        this.sendMap(
          mapping.gateway,
          mapping.clientIp,
          PCP_PROTOCOL_UDP,
          port,
          0,
          mapping.udp.nonce,
        ),
      );
    }
    await Promise.allSettled(requests);
    this.mappings.delete(port);
  }

  /** 关闭客户端并清理映射 */
  close(): void {
    this.mappings.clear();
    this.gateway = null;
  }

  /** 解析网关地址 */
  private async resolveGateway(): Promise<string> {
    if (this.options.gateway?.trim()) {
      this.gateway = this.options.gateway.trim();
      return this.gateway;
    }
    if (this.gateway) {
      return this.gateway;
    }
    const detected = await defaultGatewayV4();
    if (!detected?.gateway) {
      throw new Error('未找到默认网关，无法使用 PCP');
    }
    const gateway = detected.gateway;
    this.gateway = gateway;
    return gateway;
  }

  /** 获取到网关的本地地址 */
  private resolveClientIp(gateway: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const socket = createSocket('udp4');
      const cleanup = (): void => {
        try {
          socket.close();
        } catch {
          // 已关闭时忽略
        }
      };
      socket.once('error', (error) => {
        cleanup();
        reject(error);
      });
      socket.connect(PCP_SERVER_PORT, gateway, () => {
        try {
          resolve(socket.address().address);
        } catch (error) {
          reject(error);
        } finally {
          cleanup();
        }
      });
    });
  }

  /** 发送一次映射请求 */
  private async sendMap(
    gateway: string,
    clientIp: string,
    protocol: number,
    port: number,
    lifetime: number,
    existingNonce?: Buffer,
  ): Promise<PcpMapResponse & { nonce: Buffer }> {
    const nonce = existingNonce ?? randomBytes(12);
    const request = buildPcpMapRequest({
      clientIp,
      nonce,
      protocol,
      internalPort: port,
      suggestedExternalPort: lifetime === 0 ? 0 : port,
      lifetime,
    });
    const retries = Math.max(1, this.options.retries ?? 3);
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < retries; attempt += 1) {
      try {
        const response = await this.exchange(gateway, request, nonce);
        return { ...response, nonce };
      } catch (error) {
        lastError = error as Error;
      }
    }
    throw lastError ?? new Error('PCP 请求失败');
  }

  /** 发送请求并等待匹配响应 */
  private exchange(
    gateway: string,
    request: Buffer,
    nonce: Buffer,
  ): Promise<PcpMapResponse> {
    const timeoutMs = this.options.timeoutMs ?? 2500;
    return new Promise<PcpMapResponse>((resolve, reject) => {
      const socket: Socket = createSocket('udp4');
      let settled = false;
      const finish = (error: Error | null, result?: PcpMapResponse): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        try {
          socket.close();
        } catch {
          // 已关闭时忽略
        }
        if (error) {
          reject(error);
        } else if (result) {
          resolve(result);
        }
      };
      const timer = setTimeout(() => {
        finish(new Error('PCP 请求超时'));
      }, timeoutMs);
      socket.once('message', (message) => {
        try {
          finish(null, parsePcpMapResponse(message, nonce));
        } catch (error) {
          if ((error as Error).message.includes('nonce')) {
            return;
          }
          finish(error as Error);
        }
      });
      socket.once('error', (error) => {
        finish(error);
      });
      socket.send(request, PCP_SERVER_PORT, gateway, (error) => {
        if (error) {
          finish(error);
        }
      });
    });
  }
}

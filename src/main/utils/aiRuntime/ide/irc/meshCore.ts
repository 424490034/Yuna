// info 实例侧 mesh：同步名单、向其他实例发消息，并把来件交给本地 IRC 总线
import { randomUUID } from 'node:crypto';

import type { IrcDeliveryReceipt } from './ircBusCore';
import { MeshLink } from './meshLinkCore';
import {
  AGENT_MESH_MAIN_TARGET,
  formatPeerAddress,
  parsePeerAddress,
  type MeshDown,
  type MeshPeer,
  type MeshUp,
  type PeerAddress,
} from './meshProtocolCore';
import { MeshReceiptTracker } from './meshReceiptCore';
import { readSidecar, type SidecarSnapshot } from './sidecarCore';
import type { AgentMeshOptions, MeshAgentSource, MeshLocalDelivery } from './meshTypesCore';

export type {
  MeshDaemonClient,
  MeshOpenRequest,
  MeshOpenResult,
  MeshTunnel,
} from './meshLinkCore';
export type { AgentMeshOptions, MeshAgentSource, MeshLocalDelivery } from './meshTypesCore';

// info 连接断开后的重连延迟
const DEFAULT_REJOIN_DELAY_MS = 1_000;

// info 实例侧 mesh
export class AgentMesh {
  // info 本实例 pid
  private readonly pid: number;
  // info agent 状态源
  private readonly source: MeshAgentSource;
  // info 本地投递函数
  private readonly deliverLocal: (message: MeshLocalDelivery) => Promise<IrcDeliveryReceipt>;
  // info room 连接层
  private readonly link: MeshLink;
  // info 回执与唤醒预算
  private readonly receipts: MeshReceiptTracker;
  // info 名单（pid -> 实例）
  private readonly peerMap = new Map<number, MeshPeer>();
  // info 是否已启动
  private started = false;
  // info 取消注册表订阅
  private unsubscribeSource: (() => void) | undefined;

  constructor(options: AgentMeshOptions) {
    this.pid = options.pid ?? process.pid;
    this.source = options.source;
    this.deliverLocal = options.deliverLocal;
    this.receipts = new MeshReceiptTracker({
      ...(options.receiptTimeoutMs !== undefined ? { receiptTimeoutMs: options.receiptTimeoutMs } : {}),
      ...(options.wakeBudget !== undefined ? { wakeBudget: options.wakeBudget } : {}),
      ...(options.wakeWindowMs !== undefined ? { wakeWindowMs: options.wakeWindowMs } : {}),
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    this.link = new MeshLink({
      projectDir: options.projectDir,
      client: options.client,
      rejoinDelayMs: options.rejoinDelayMs ?? DEFAULT_REJOIN_DELAY_MS,
      onDown: (message) => this.onMessage(message),
      onConnected: () => this.publishState(),
      onDisconnected: () => this.onDisconnected(),
      onError: options.onError ?? (() => undefined),
    });
  }

  // info 启动连接（幂等）
  start(): Promise<boolean> {
    if (!this.started) {
      this.started = true;
      this.unsubscribeSource = this.source.subscribe?.(() => this.publishState());
    }
    return this.link.start();
  }

  // info 停止并释放租约
  stop(): void {
    this.unsubscribeSource?.();
    this.unsubscribeSource = undefined;
    this.link.stop();
    this.onDisconnected();
  }

  // info 是否已连上 room
  isConnected(): boolean {
    return this.link.isConnected();
  }

  // info 当前活跃实例（排除自身）
  peers(): MeshPeer[] {
    return [...this.peerMap.values()].filter((peer) => peer.pid !== this.pid);
  }

  // info 按 pid 取实例（自身返回 undefined）
  peer(pid: number): MeshPeer | undefined {
    return pid === this.pid ? undefined : this.peerMap.get(pid);
  }

  // info 向远端实例投递并等待回执
  async send(
    to: PeerAddress,
    from: string,
    body: string,
    progress?: boolean,
  ): Promise<IrcDeliveryReceipt> {
    const address = formatPeerAddress(to);
    if (!this.link.isConnected()) {
      return { to: address, outcome: 'failed', error: '未连接 agent mesh。' };
    }
    if (to.pid === this.pid) {
      return { to: address, outcome: 'failed', error: '不能向本实例自身发送跨实例消息。' };
    }
    if (!this.peerMap.has(to.pid)) {
      return { to: address, outcome: 'failed', error: `项目内不存在 pid ${to.pid} 的实例。` };
    }
    const target = to.id ?? AGENT_MESH_MAIN_TARGET;
    const id = randomUUID();
    const promise = this.receipts.track(id, address);
    // info 发送方为自身主代理时用哨兵值，收件实例据此还原为自身主代理 id
    const main = this.source.mainAgentId();
    const wireFrom = main !== undefined && from === main ? AGENT_MESH_MAIN_TARGET : from;
    this.emit({
      t: 'send',
      id,
      toPid: to.pid,
      to: target,
      from: wireFrom,
      body,
      ...(progress ? { progress: true } : {}),
    });
    return promise;
  }

  // info 跨实例路由判定：仅已知远端实例返回投递承诺，本地目标返回 undefined
  routeRemote(message: { to: string; from: string; body: string; progress?: boolean }):
    | Promise<IrcDeliveryReceipt>
    | undefined {
    const address = parsePeerAddress(message.to);
    if (!address || address.pid === this.pid || !this.peerMap.has(address.pid)) {
      return undefined;
    }
    return this.send(address, message.from, message.body, message.progress);
  }

  // info 读取远端实例已发布产物（同机 sidecar 成对文件）
  readPeerOutput(pid: number, agentId: string): Promise<SidecarSnapshot | undefined> {
    const agent = this.peer(pid)?.agents.find((item) => item.id === agentId);
    if (!agent?.artifactsDir) {
      return Promise.resolve(undefined);
    }
    return readSidecar(agent.artifactsDir, agentId);
  }

  // info 公告当前状态（注册表变化或连接后触发）
  publishState(): void {
    if (!this.link.isConnected()) {
      return;
    }
    this.emit({ t: 'state', state: this.source.state() });
  }

  // info 连接断开：清名单并结算待回执
  private onDisconnected(): void {
    this.peerMap.clear();
    this.receipts.failAll('agent mesh 连接已关闭。');
  }

  // info 处理 room 下行消息
  private onMessage(message: MeshDown): void {
    switch (message.t) {
      case 'roster':
        this.peerMap.clear();
        for (const peer of message.peers) {
          this.peerMap.set(peer.pid, peer);
        }
        return;
      case 'peer':
        this.peerMap.set(message.peer.pid, message.peer);
        return;
      case 'receipt':
        this.receipts.resolve(message.id, message.receipt);
        return;
      case 'deliver':
        void this.deliver(message);
        return;
      default:
        return;
    }
  }

  // info 把远端来件交给本地 IRC 总线并回报回执
  private async deliver(message: Extract<MeshDown, { t: 'deliver' }>): Promise<void> {
    // info 主代理哨兵值还原为本实例主代理 id；来源哨兵剥离 id 只留 pid 归属
    const main = this.source.mainAgentId();
    const localTo = message.to === AGENT_MESH_MAIN_TARGET ? (main ?? message.to) : message.to;
    let receipt: IrcDeliveryReceipt;
    if (!message.progress && !this.receipts.spendWake(message.fromPid)) {
      receipt = {
        to: localTo,
        outcome: 'failed',
        error: `已拒绝：实例 ${this.pid} 每 ${this.receipts.wakeWindowMs / 60_000} 分钟最多接受同一来源 ${this.receipts.wakeBudget} 条消息。`,
      };
    } else {
      const from = formatPeerAddress({
        pid: message.fromPid,
        ...(message.from === AGENT_MESH_MAIN_TARGET ? {} : { id: message.from }),
      });
      try {
        receipt = await this.deliverLocal({
          from,
          to: localTo,
          body: message.body,
          ...(message.progress ? { progress: true } : {}),
        });
      } catch (error) {
        receipt = {
          to: localTo,
          outcome: 'failed',
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
    this.emit({ t: 'receipt', id: message.id, receipt });
  }

  // info 发送一条上行消息
  private emit(message: MeshUp): boolean {
    return this.link.send(message);
  }
}

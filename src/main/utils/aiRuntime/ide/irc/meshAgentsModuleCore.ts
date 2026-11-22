// info 守护进程 agents room 模块：只转发同项目实例之间的 mesh 消息，不承载投递语义
import type { DaemonModule, ModuleExit, ModuleTunnel, ModuleUnit } from '../services/daemon/unified/module';
import type { ModuleLogger } from '../services/daemon/unified/moduleLogCore';
import { createExitDeferred, isRecord, type PendingSend, type RoomTunnel } from './meshModuleSupport';
import {
  AGENT_MESH_KIND,
  AGENT_MESH_LABEL,
  AGENT_MESH_VERSION,
  lineReader,
  type MeshDown,
  type MeshPeer,
  type MeshState,
  type MeshUp,
} from './meshProtocolCore';

// info 项目 room 单位
export class AgentMeshRoom implements ModuleUnit {
  // info 展示标签
  readonly label = AGENT_MESH_LABEL;
  // info connectionId -> 隧道
  private readonly tunnels = new Map<string, RoomTunnel>();
  // info pid -> 已握手隧道（投递落点）
  private readonly byPid = new Map<number, RoomTunnel>();
  // info pid -> 最近公告状态（名单来源）
  private readonly states = new Map<number, MeshState>();
  // info 待回执发送
  private readonly pending = new Map<string, PendingSend>();
  // info 退出承诺
  private readonly exit = createExitDeferred();
  // info 就绪承诺（无异步启动）
  readonly ready: Promise<void> = Promise.resolve();
  // info 退出承诺
  readonly exited: Promise<ModuleExit> = this.exit.promise;
  // info 统一日志写入器
  private log: ModuleLogger | undefined;

  // info 绑定统一日志
  bindLogger(logger: ModuleLogger): void {
    this.log = logger;
  }

  // info 房间进程集合（已握手实例）
  pids(): number[] {
    return [...this.states.keys()];
  }

  // info 转发为同步操作，无在途工作
  busy(): boolean {
    return false;
  }

  // info 挂载实例隧道并开始握手
  attach(tunnel: ModuleTunnel): void {
    const record: RoomTunnel = {
      connectionId: tunnel.client.connectionId,
      pid: tunnel.client.pid,
      tunnel,
      state: undefined,
    };
    this.tunnels.set(record.connectionId, record);
    const feed = lineReader((message) => {
      if (isRecord(message)) {
        this.onMessage(record, message as unknown as MeshUp);
      }
    });
    tunnel.start(
      (chunk) => feed(chunk),
      () => this.dropTunnel(record),
    );
  }

  // info 停止房间：关闭全部隧道并结算退出
  stop(reason: string): Promise<void> {
    for (const record of [...this.tunnels.values()]) {
      record.tunnel.close();
    }
    this.log?.info(`room stopped: ${reason}`);
    this.tunnels.clear();
    this.byPid.clear();
    this.states.clear();
    this.pending.clear();
    this.exit.resolve({ exitCode: 0, reason });
    return Promise.resolve();
  }

  // info 处理实例上行消息
  private onMessage(record: RoomTunnel, message: MeshUp): void {
    switch (message.t) {
      case 'state':
        this.onState(record, message.state);
        return;
      case 'send':
        this.onSend(record, message);
        return;
      case 'receipt':
        this.onReceipt(record, message);
        return;
      default:
        // info 未知消息类型：忽略（兼容后续版本）
        return;
    }
  }

  // info 更新实例状态并广播名单/单实例变化
  private onState(record: RoomTunnel, state: MeshState): void {
    const joined = !this.states.has(record.pid);
    record.state = state;
    this.states.set(record.pid, state);
    this.byPid.set(record.pid, record);
    if (joined) this.log?.info(`peer joined ${record.pid}`);
    this.sendTo(record, { t: 'roster', peers: this.snapshotPeers() });
    const peer: MeshPeer = { pid: record.pid, ...state };
    for (const other of this.tunnels.values()) {
      if (other.connectionId !== record.connectionId && other.state) {
        this.sendTo(other, { t: 'peer', peer });
      }
    }
  }

  // info 转发一次发送到目标实例，并登记待回执
  private onSend(record: RoomTunnel, message: Extract<MeshUp, { t: 'send' }>): void {
    if (message.toPid === record.pid) {
      this.sendReceipt(record, message.id, {
        to: message.to,
        outcome: 'failed',
        error: '不能向本实例自身发送跨实例消息。',
      });
      return;
    }
    const target = this.byPid.get(message.toPid);
    if (!target || !target.state) {
      this.sendReceipt(record, message.id, {
        to: message.to,
        outcome: 'failed',
        error: `项目内不存在 pid ${message.toPid} 的实例。`,
      });
      return;
    }
    this.pending.set(message.id, { sender: record, targetPid: message.toPid });
    const delivered = this.sendTo(target, {
      t: 'deliver',
      id: message.id,
      fromPid: record.pid,
      from: message.from,
      to: message.to,
      body: message.body,
      ...(message.progress ? { progress: true } : {}),
    });
    if (!delivered) {
      this.pending.delete(message.id);
      this.sendReceipt(record, message.id, {
        to: message.to,
        outcome: 'failed',
        error: `pid ${message.toPid} 的实例连接已断开。`,
      });
    }
  }

  // info 把目标实例回执路回原发送实例
  private onReceipt(_record: RoomTunnel, message: Extract<MeshUp, { t: 'receipt' }>): void {
    const pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);
    this.sendTo(pending.sender, { t: 'receipt', id: message.id, receipt: message.receipt });
  }

  // info 隧道断开：清理其状态与待回执，并广播新名单
  private dropTunnel(record: RoomTunnel): void {
    if (this.tunnels.get(record.connectionId) !== record) {
      return;
    }
    this.tunnels.delete(record.connectionId);
    if (this.byPid.get(record.pid) === record) {
      this.byPid.delete(record.pid);
      this.states.delete(record.pid);
      this.log?.info(`peer left ${record.pid}`);
    }
    for (const [id, pending] of this.pending) {
      // info 发送方断开直接丢弃；目标断开给发送方补失败回执
      if (pending.sender === record) {
        this.pending.delete(id);
        continue;
      }
      if (pending.targetPid === record.pid) {
        this.pending.delete(id);
        this.sendReceipt(pending.sender, id, {
          to: String(record.pid),
          outcome: 'failed',
          error: `pid ${record.pid} 的实例连接已断开。`,
        });
      }
    }
    const roster: MeshDown = { t: 'roster', peers: this.snapshotPeers() };
    for (const other of this.tunnels.values()) {
      if (other.state) {
        this.sendTo(other, roster);
      }
    }
  }

  // info 当前名单快照（仅已握手实例）
  private snapshotPeers(): MeshPeer[] {
    const peers: MeshPeer[] = [];
    for (const [pid, state] of this.states) {
      peers.push({ pid, ...state });
    }
    return peers;
  }

  // info 向指定隧道发送一条下行消息
  private sendTo(record: RoomTunnel, message: MeshDown): boolean {
    return record.tunnel.send(`${JSON.stringify(message)}\n`);
  }

  // info 发送失败回执
  private sendReceipt(
    record: RoomTunnel,
    id: string,
    receipt: Extract<MeshDown, { t: 'receipt' }>['receipt'],
  ): void {
    this.sendTo(record, { t: 'receipt', id, receipt });
  }
}

// info agents room 守护进程模块
export const agentMeshModule: DaemonModule = {
  kind: AGENT_MESH_KIND,
  version: AGENT_MESH_VERSION,
  policy: () => ({
    hold: 'leases',
    idleMs: 0,
    onIdle: 'stop',
    restart: 'no',
    survive: 'none',
  }),
  open: (context) => {
    context.log?.info('room opened');
    return new AgentMeshRoom();
  },
};

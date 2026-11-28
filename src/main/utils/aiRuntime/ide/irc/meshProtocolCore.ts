// info 跨实例 agent mesh 线协议：同项目多实例经守护进程 room 单位互发代理消息
// info 每个实例向项目 room 挂一条 LF 分隔 JSON 隧道；实例按 pid 编址，子代理形如 <pid>/<id>
import type { AgentStatus } from '../registry/agentRegistryCore';
import type { IrcDeliveryReceipt } from './ircBusCore';

// info 守护进程模块类型（welcome.caps 键）
export const AGENT_MESH_KIND = 'agents';

// info 协议版本（不兼容变更时递增）
export const AGENT_MESH_VERSION = 2;

// info 每个项目作用域唯一的 room 单位键
export const AGENT_MESH_ROOM_KEY = 'room';

// info room 单位展示标签
export const AGENT_MESH_LABEL = 'agent mesh';

// info 主代理线协议哨兵值：实例主代理 id 因线程而异，跨实例投递与来源统一用该值，
// info 由收件实例替换/还原为自身主代理 id，归属仍以 pid 为准
export const AGENT_MESH_MAIN_TARGET = 'main';

// info 子代理在当前实例发布的状态与转录位置
export interface MeshSubagent {
  // info 子代理 id
  id: string;
  // info 运行状态
  status: AgentStatus;
  // info 会话转录文件
  sessionFile: string;
  // info 产物目录（sidecar 配对定位）
  artifactsDir: string | null;
}

// info 实例向 room 公告的注册表状态
export interface MeshState {
  // info 主会话转录（其产物目录存放已发布输出）
  sessionFile: string | null;
  // info 主代理状态
  status: AgentStatus | 'unknown';
  // info 子代理清单
  agents: MeshSubagent[];
}

// info room 名单中的一个实例（状态 + pid）
export interface MeshPeer extends MeshState {
  // info 实例进程 pid
  pid: number;
}

// info 实例 → room 消息
export type MeshUp =
  | { t: 'state'; state: MeshState }
  | {
      t: 'send';
      id: string;
      toPid: number;
      to: string;
      from: string;
      body: string;
      progress?: boolean;
    }
  | { t: 'receipt'; id: string; receipt: IrcDeliveryReceipt };

// info room → 实例消息
export type MeshDown =
  | { t: 'roster'; peers: MeshPeer[] }
  | { t: 'peer'; peer: MeshPeer }
  | {
      t: 'deliver';
      id: string;
      fromPid: number;
      from: string;
      to: string;
      body: string;
      progress?: boolean;
    }
  | { t: 'receipt'; id: string; receipt: IrcDeliveryReceipt };

// info 远端实例地址：pid（其主代理）或 pid/id
export interface PeerAddress {
  // info 实例 pid
  pid: number;
  // info 实例内 agent id；缺省表示主代理
  id?: string;
}

// info 把隧道字节流切成 LF 分隔 JSON 行
export function lineReader(onMessage: (message: unknown) => void): (chunk: Uint8Array) => void {
  // info 增量解码器（跨块 UTF-8 安全）
  const decoder = new TextDecoder();
  // info 未成行的缓冲
  let buffered = '';
  return (chunk) => {
    buffered += decoder.decode(chunk, { stream: true });
    for (let newline = buffered.indexOf('\n'); newline >= 0; newline = buffered.indexOf('\n')) {
      // info 行内首尾空白去除
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      if (!line) {
        continue;
      }
      try {
        onMessage(JSON.parse(line) as unknown);
      } catch {
        // info 版本不一致产生的坏行：跳过
      }
    }
  };
}

// info 解析远端地址 <pid> 或 <pid>/<id>；本地 id 返回 undefined
export function parsePeerAddress(address: string): PeerAddress | undefined {
  // info 仅纯数字 pid（可带一段 agent id）视为远端，本地 id 不误判
  const match = /^(\d+)(?:\/([A-Za-z0-9_.-]+))?$/.exec(address);
  if (!match) {
    return undefined;
  }
  const pid = Number(match[1]);
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return undefined;
  }
  return match[2] ? { pid, id: match[2] } : { pid };
}

// info 把远端地址格式化为消息 from/to 文本
export function formatPeerAddress(address: PeerAddress): string {
  return address.id ? `${address.pid}/${address.id}` : String(address.pid);
}

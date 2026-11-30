// info 跨实例任务消息：开关解析、远端地址判定、实例归属与名单呈现
import { parsePeerAddress, type MeshPeer, type PeerAddress } from './meshProtocolCore';

// info 任务跨实例消息设置键（缺省开启）
export const TASK_CROSS_INSTANCE_SETTING_ID = 'task.crossInstance';

// info 旧版 mesh 开关键（显式关闭仍视为退出跨实例）
export const IRC_MESH_SETTING_ID = 'irc.mesh';

// info 普通对象判定
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取布尔设置：flat 键优先，其次按首段命名空间取嵌套对象同名键
function readBooleanSetting(
  settings: Record<string, unknown> | undefined,
  key: string,
): boolean | undefined {
  if (!settings) {
    return undefined;
  }
  const flat = settings[key];
  if (typeof flat === 'boolean') {
    return flat;
  }
  const [head, ...rest] = key.split('.');
  if (!head || rest.length === 0) {
    return undefined;
  }
  const nested = settings[head];
  if (!isRecord(nested)) {
    return undefined;
  }
  const value = nested[rest.join('.')];
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * 判定是否启用跨实例任务消息。
 * 缺省开启；IRC 总线硬关闭或显式 task.crossInstance=false 时关闭；
 * 旧版 irc.mesh 显式关闭同样视为退出跨实例。
 */
export function isTaskCrossInstanceEnabled(settings: Record<string, unknown> | undefined): boolean {
  if (settings?.irc === false) {
    return false;
  }
  if (readBooleanSetting(settings, 'irc.enabled') === false) {
    return false;
  }
  const configured = readBooleanSetting(settings, TASK_CROSS_INSTANCE_SETTING_ID);
  if (configured !== undefined) {
    return configured;
  }
  if (readBooleanSetting(settings, IRC_MESH_SETTING_ID) === false) {
    return false;
  }
  return true;
}

// info 跨实例 URL 目标：pid 与子代理 id 分列，剩余段为 JSON 提取路径
export interface CrossInstanceUrlTarget {
  // info 远端地址（pid 或 pid/id）
  address: PeerAddress;
  // info 子代理 id 之后的 JSON 提取段
  segments: string[];
}

/**
 * 解析 pid 形式的 agent:// 目标：`<pid>` 为其主代理，`<pid>/<id>/<json-path>` 为其子代理。
 * 非纯数字 host 返回 undefined，交由本地任务 id 处理。
 */
export function resolveCrossInstanceUrl(input: {
  host: string;
  segments: readonly string[];
}): CrossInstanceUrlTarget | undefined {
  if (!/^\d+$/.test(input.host)) {
    return undefined;
  }
  const pid = Number(input.host);
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return undefined;
  }
  const [agentId, ...rest] = input.segments;
  return {
    address: { pid, ...(agentId ? { id: agentId } : {}) },
    segments: rest,
  };
}

// info 兼容旧地址字符串形态的目标判定
export type CrossInstanceTarget =
  | { kind: 'peers' }
  | { kind: 'remote'; address: PeerAddress }
  | { kind: 'local' };

// info 解析 `peers` / `<pid>` / `<pid>/<id>`；其余视为本地 id
export function resolveCrossInstanceTarget(raw: string): CrossInstanceTarget {
  if (raw === 'peers') {
    return { kind: 'peers' };
  }
  const address = parsePeerAddress(raw);
  return address ? { kind: 'remote', address } : { kind: 'local' };
}

/**
 * 实例归属标签：主代理为 `<pid>`，子代理为 `<pid>/<id>`。
 */
export function formatInstanceOwner(address: PeerAddress): string {
  return address.id ? `${address.pid}/${address.id}` : String(address.pid);
}

// info 远端实例子代理视图
export interface CrossInstanceAgentView {
  // info 子代理 id
  id: string;
  // info 运行状态
  status: string;
}

// info 远端实例视图（归属 pid + 公告状态 + 子代理名单）
export interface CrossInstancePeerView {
  // info 实例进程 pid（归属键）
  pid: number;
  // info 主代理状态
  status: string;
  // info 主会话转录文件（缺省未发布）
  sessionFile: string | null;
  // info 子代理名单
  agents: CrossInstanceAgentView[];
}

// info 把 mesh 名单条目转为呈现用视图（剔除产物目录等内部字段）
export function toCrossInstancePeerView(peer: MeshPeer): CrossInstancePeerView {
  return {
    pid: peer.pid,
    status: peer.status,
    sessionFile: peer.sessionFile,
    agents: peer.agents.map((agent) => ({ id: agent.id, status: agent.status })),
  };
}

/**
 * 名单呈现：列出项目内其他实例，并给读取/投递入口。
 */
export function renderCrossInstanceRoster(input: {
  localPid: number;
  peers: readonly CrossInstancePeerView[];
}): string {
  const lines = ['# 项目内其他实例', '', `本实例：${input.localPid}`, ''];
  if (input.peers.length === 0) {
    lines.push('（暂无其他实例）');
  } else {
    for (const peer of input.peers) {
      lines.push(`- agent://${peer.pid} — ${peer.status}（子代理 ${peer.agents.length} 个）`);
    }
    lines.push('', '读取 agent://<pid>/<id> 查看子代理输出；write agent://<pid> 向该实例主代理投递消息。');
  }
  return lines.join('\n');
}

/**
 * 单实例呈现：主代理状态、会话文件与子代理名单（标注归属 pid）。
 */
export function renderCrossInstancePeerSummary(input: {
  localPid: number;
  peer: CrossInstancePeerView;
}): string {
  const { peer } = input;
  const lines = [
    `# 实例 ${peer.pid}（${peer.status}）`,
    '',
    `归属：agent://${peer.pid}（本实例 ${input.localPid}）`,
    '',
    peer.sessionFile ? `会话文件：${peer.sessionFile}` : '会话文件：未发布',
  ];
  if (peer.agents.length === 0) {
    lines.push('', '（暂无子代理）');
  } else {
    lines.push('', '## 子代理');
    for (const agent of peer.agents) {
      lines.push(`- agent://${peer.pid}/${agent.id} — ${agent.status}`);
    }
  }
  return lines.join('\n');
}

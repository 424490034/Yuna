// info 实例侧 mesh 公共类型：agent 状态源、本地投递与构造选项
import type { IrcDeliveryReceipt } from './ircBusCore';
import type { MeshDaemonClient } from './meshLinkCore';
import type { MeshState } from './meshProtocolCore';

// info 本实例 agent 状态源
export interface MeshAgentSource {
  // info mesh 主代理 id（远端 <pid> 简写落点）
  mainAgentId(): string | undefined;
  // info 当前公告状态
  state(): MeshState;
  // info 注册表变更订阅（可选）
  subscribe?(listener: () => void): () => void;
}

// info 本地投递入参
export interface MeshLocalDelivery {
  // info 远端地址化后的发送方
  from: string;
  // info 本地收件 agent id
  to: string;
  // info 正文
  body: string;
  // info 进度标记
  progress?: boolean;
}

// info 实例侧 mesh 选项
export interface AgentMeshOptions {
  // info 项目目录（room 作用域隔离依据）
  projectDir: string;
  // info 守护进程客户端
  client: MeshDaemonClient;
  // info 本实例 agent 状态源
  source: MeshAgentSource;
  // info 本地投递（由本地 IRC 总线完成）
  deliverLocal(message: MeshLocalDelivery): Promise<IrcDeliveryReceipt>;
  // info 本实例 pid（测试可注入）
  pid?: number;
  // info 时钟（测试可注入）
  now?(): number;
  // info 回执超时
  receiptTimeoutMs?: number;
  // info 唤醒预算
  wakeBudget?: number;
  // info 唤醒窗口
  wakeWindowMs?: number;
  // info 重连延迟
  rejoinDelayMs?: number;
  // info 连接/重连失败诊断
  onError?(error: unknown): void;
}

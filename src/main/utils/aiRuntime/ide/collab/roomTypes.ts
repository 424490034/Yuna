/**
 * 房间与参与者记录/视图类型。
 */
import type { CollabOpLog } from './opLogCore';
import type { CollabFrameQueue } from './queueCore';
import type { CollabRelayClient, CollabRelayStatus } from './relayClientCore';
import type { CollabEntry, CollabInputKind, CollabSessionState, CollabShareScope } from './types';
import type { CollabRoomSecrets } from './cryptoCore';

/** guest 记录 */
export interface CollabGuestRecord {
  /** guest 标识 */
  guestId: string;
  /** 显示名 */
  displayName: string;
  /** 是否只读 */
  readOnly: boolean;
  /** 加入时间 */
  joinedAt: number;
  /** 最近心跳时间 */
  lastSeenAt: number;
  /** guest 已复制条目 */
  entries: CollabEntry[];
  /** guest 已收到最大序号 */
  lastSeq: number;
  /** guest 已确认的最大操作序号（poll ack 语义） */
  ackSeq: number;
  /** 是否已向 guest 投递过快照 */
  snapshotSent: boolean;
  /** 最近一次 poll 已交付的最大游标（ack 不能超过该值） */
  deliveredCursor: number;
  /** guest 已复制条目 id */
  entryIds: Set<string>;
  /** 待发送帧队列 */
  queue: CollabFrameQueue;
  /** 是否必须重新收快照 */
  resyncRequired: boolean;
}

/** 房间记录 */
export interface CollabRoomRecord {
  /** 房间标识 */
  roomId: string;
  /** host 标识 */
  hostId: string;
  /** 被共享会话 */
  sessionId: string;
  /** 共享范围 */
  scope: CollabShareScope;
  /** 是否只读 */
  readOnly: boolean;
  /** 创建时间 */
  createdAt: number;
  /** 最近更新时间 */
  updatedAt: number;
  /** host 最近心跳 */
  lastHostSeenAt: number;
  /** 口令材料（无口令时为空） */
  secrets?: CollabRoomSecrets;
  /** 增量日志 */
  log: CollabOpLog;
  /** 快照整体摘要 */
  snapshotDigest: string;
  /** host 当前条目 */
  entries: CollabEntry[];
  /** host 当前条目 id 集合（增量 diff 用） */
  entryIds: Set<string>;
  /** 宿主会话活动态快照（压缩/重试/续跑快捷键） */
  sessionState?: CollabSessionState;
  /** 活动态序列化快照，仅用于变化比较 */
  sessionStateJson?: string;
  /** guest 池 */
  guests: Map<string, CollabGuestRecord>;
  /** 可选 relay 客户端 */
  relay?: CollabRelayClient;
  /** 已启用的 relay 配置（换房重建连接用，不对外展示） */
  relayConfig?: { url: string; token?: string };
  /** 期望写令牌（仅内存持有，用于校验 guest write-token，绝不落盘或日志） */
  writeToken?: string;
}

/** 房间公共视图（不含口令与密钥） */
export interface CollabRoomView {
  /** 房间标识 */
  roomId: string;
  /** host 标识 */
  hostId: string;
  /** 会话标识 */
  sessionId: string;
  /** 共享范围 */
  scope: CollabShareScope;
  /** 是否只读 */
  readOnly: boolean;
  /** 参与者数量（含 host） */
  participants: number;
  /** 条目数量 */
  entryCount: number;
  /** 快照摘要 */
  snapshotDigest: string;
  /** 日志起点序号 */
  baseSeq: number;
  /** 最新序号 */
  nextSeq: number;
  /** 是否启用 relay */
  relayEnabled: boolean;
  /** relay 状态 */
  relayStatus: CollabRelayStatus;
  /** 宿主是否存在等待作答的挂起请求（老视图缺省，按 false 处理） */
  inputRequired?: boolean;
  /** 宿主最紧迫的等待类型（无挂起时为 null） */
  inputKind?: CollabInputKind | null;
}

/** guest 公共视图 */
export interface CollabGuestView {
  /** guest 标识 */
  guestId: string;
  /** 显示名 */
  displayName: string;
  /** 是否只读 */
  readOnly: boolean;
  /** 已收到条目数 */
  entryCount: number;
  /** 已收到最大序号 */
  lastSeq: number;
  /** 是否为经 relay 加入的远端访客（仅此类 guest 需要写令牌） */
  relayGuest?: boolean;
}

/**
 * 协作会话共享协议的基础类型与边界常量。
 * 协议只在主进程内使用，帧允许序列化后经本地 IPC 或可选中继传输。
 */

/** 基线协议版本号：协商前与旧对端默认使用的帧版本（v1/v3 协商见 protocolVersionCore） */
export const COLLAB_PROTOCOL_VERSION = 1;

/** 单帧最大字节数（UTF-8） */
export const COLLAB_MAX_FRAME_BYTES = 1024 * 1024;

/** 单个会话标识最大字符数 */
export const COLLAB_MAX_SESSION_ID_CHARS = 128;

/** 房间标识最大字符数 */
export const COLLAB_MAX_ROOM_ID_CHARS = 64;

/** 显示名最大字符数 */
export const COLLAB_MAX_DISPLAY_NAME_CHARS = 64;

/** 写令牌最大字符数（令牌只在内存比较，禁止日志与落盘） */
export const COLLAB_MAX_WRITE_TOKEN_CHARS = 512;

/** 追问唯一标识最大字符数 */
export const COLLAB_MAX_FOLLOW_UP_ID_CHARS = 128;

/** 单块快照最多携带的条目数 */
export const COLLAB_MAX_CHUNK_ENTRIES = 500;

/** 普通文本字段最大字符数 */
export const COLLAB_MAX_TEXT_CHARS = 64 * 1024;

/** 摘要字符串长度（sha256 十六进制） */
export const COLLAB_DIGEST_CHARS = 64;

/** 协作角色 */
export type CollabRole = 'host' | 'guest';

/** 续跑快捷键默认值：单独提交该文本即续跑而非发送普通消息 */
export const COLLAB_CONTINUE_SHORTCUTS: readonly string[] = ['.', 'c'];

/** 宿主等待的输入类型：权限审批、提问作答或其它对话框 */
export type CollabInputKind = 'approval' | 'ask' | 'dialog';

/** 宿主等待输入汇总（随会话活动态广播给 guest） */
export interface CollabWaitingInput {
  /** 是否存在等待作答的挂起请求 */
  inputRequired: boolean;
  /** 最紧迫的等待类型（无挂起时为 null） */
  inputKind: CollabInputKind | null;
  /** 等待请求的简短标题（无挂起时为空串，仅摘要不透出原始载荷） */
  waitingTitle: string;
}

/** 宿主会话活动态（随状态帧广播给 guest） */
export interface CollabSessionState extends CollabWaitingInput {
  /** 单独提交即可续跑的文本（`.` / `c`） */
  continueShortcuts: string[];
  /** 宿主是否正在压缩上下文 */
  isCompacting: boolean;
  /** 宿主是否处于自动重试进行态 */
  isRetrying: boolean;
}

/** 共享范围：仅当前会话或整房默认范围（范围变更仅 host 可执行） */
export type CollabShareScope = 'session' | 'room';

/** 协作 JSON 对象（会话条目允许任意可序列化结构） */
export type CollabEntry = Record<string, unknown>;

/** 增量操作类型 */
export type CollabOpKind = 'entry-append' | 'scope-update';

/** 主机推送给 guest 的增量操作 */
export interface CollabOp {
  /** 全局单调递增序号 */
  seq: number;
  /** 操作类型 */
  kind: CollabOpKind;
  /** 条目 id（entry-append 必填） */
  entryId?: string;
  /** 会话条目（entry-append 必填） */
  entry?: CollabEntry;
  /** 共享范围（scope-update 必填） */
  scope?: CollabShareScope;
}

/** 帧公共字段 */
export interface CollabFrameBase {
  /** 协议版本 */
  v: number;
  /** 会话标识 */
  sessionId: string;
  /** 帧序号（快照块使用块序号，其余使用操作序号） */
  seq: number;
}

/** v3 写令牌帧：guest 向 host 出示写权限令牌（仅 v3 协商后可用） */
export interface CollabWriteTokenFrame extends CollabFrameBase {
  /** 写令牌帧 */
  t: 'write-token';
  /** 写令牌（只在内存比较，禁止写入日志、错误文案或持久化存储） */
  token: string;
}

/** v3 追问帧：请求在运行轮结束后追加一次追问（仅 v3 协商后可用） */
export interface CollabFollowUpFrame extends CollabFrameBase {
  /** 追问帧 */
  t: 'follow-up';
  /** 追问唯一标识（用于去重） */
  followUpId: string;
  /** 追问内容 */
  text: string;
  /** 创建时间（毫秒时间戳） */
  createdAt: number;
  /** 过期时间（毫秒时间戳，0 表示不过期） */
  expiresAt: number;
}

/** v3 专属帧（必须协商为 v3 且双方声明对应能力后才发送/接收） */
export type CollabV3Frame = CollabWriteTokenFrame | CollabFollowUpFrame;

/** 主机到 guest 的帧 */
export type CollabHostFrame =
  | CollabV3Frame
  | (CollabFrameBase & {
      /** 欢迎帧 */
      t: 'welcome';
      /** 房间标识 */
      roomId: string;
      /** 快照条目总数 */
      entryCount: number;
      /** 快照整体摘要 */
      snapshotDigest: string;
      /** 是否只读 */
      readOnly: boolean;
      /** 显示名 */
      displayName: string;
      /** 当前日志起点序号 */
      baseSeq: number;
      /** 该 guest 协商出的协议版本（v3 写权限入口判定用） */
      protocolVersion?: number;
      /** 宿主是否要求 guest 出示写令牌 */
      writeTokenRequired?: boolean;
    })
  | (CollabFrameBase & {
      /** 快照分块 */
      t: 'snapshot-chunk';
      /** 块序号（从 0 开始） */
      chunkIndex: number;
      /** 块总数 */
      chunkCount: number;
      /** 块内条目 */
      entries: CollabEntry[];
      /** 块摘要 */
      digest: string;
      /** 是否最后一块 */
      final: boolean;
    })
  | (CollabFrameBase & {
      /** 增量操作 */
      t: 'op';
      /** 操作内容 */
      op: CollabOp;
    })
  | (CollabFrameBase & {
      /** 房间状态 */
      t: 'state';
      /** 参与者数量 */
      participants: number;
      /** 共享范围 */
      scope: CollabShareScope;
      /** 续跑快捷键（老宿主缺省为空） */
      continueShortcuts?: string[];
      /** 宿主是否正在压缩（老宿主缺省，按 false 处理） */
      isCompacting?: boolean;
      /** 宿主是否自动重试中（老宿主缺省，按 false 处理） */
      isRetrying?: boolean;
      /** 宿主是否存在等待作答的挂起请求（老宿主缺省，按 false 处理） */
      inputRequired?: boolean;
      /** 宿主最紧迫的等待类型（仅 inputRequired 为真时下发） */
      inputKind?: CollabInputKind;
      /** 等待请求的简短标题（仅 inputRequired 为真时下发） */
      waitingTitle?: string;
    })
  | (CollabFrameBase & {
      /** 结束帧 */
      t: 'bye';
      /** 结束原因 */
      reason: string;
    })
  | (CollabFrameBase & {
      /** 错误帧 */
      t: 'error';
      /** 错误码 */
      code: string;
      /** 错误描述 */
      message: string;
      /** 是否要求重新同步 */
      resync?: boolean;
    });

/** guest 到主机的帧 */
export type CollabGuestFrame =
  | (CollabFrameBase & {
      /** 握手帧 */
      t: 'hello';
      /** 房间标识 */
      roomId: string;
      /** 显示名 */
      displayName: string;
    })
  | (CollabFrameBase & {
      /** 离开帧 */
      t: 'leave';
    })
  | (CollabFrameBase & {
      /** 重同步请求 */
      t: 'resync';
      /** guest 已收到的最大序号 */
      fromSeq: number;
    })
  | (CollabFrameBase & {
      /** 心跳帧 */
      t: 'ping';
    })
  | (CollabFrameBase & {
      /** 停止共享请求（仅 host 可执行） */
      t: 'stop-share';
      /** 房间标识 */
      roomId: string;
    })
  | CollabV3Frame;

/** 任意方向的协作帧 */
export type CollabFrame = CollabHostFrame | CollabGuestFrame;

/** 协作错误码 */
export type CollabErrorCode =
  | 'invalid-frame'
  | 'unsupported-version'
  | 'frame-too-large'
  | 'invalid-field'
  | 'not-found'
  | 'forbidden'
  | 'invalid-passphrase'
  | 'session-unavailable'
  | 'queue-overflow'
  | 'relay-invalid'
  | 'resync-required';

/** 统一结果类型 */
export type CollabResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: CollabErrorCode; message: string };

/** 生成成功结果 */
export function collabOk<T>(value: T): CollabResult<T> {
  return { ok: true, value };
}

/** 生成失败结果 */
export function collabFail<T>(code: CollabErrorCode, message: string): CollabResult<T> {
  return { ok: false, code, message };
}

/** 快照块结构 */
export interface CollabSnapshotChunk {
  /** 块序号 */
  chunkIndex: number;
  /** 块总数 */
  chunkCount: number;
  /** 块内条目 */
  entries: CollabEntry[];
  /** 块摘要 */
  digest: string;
  /** 是否最后一块 */
  final: boolean;
}

/** 入队帧载荷 */
export interface CollabQueuedFrame {
  /** 待发送帧 */
  frame: CollabFrame;
  /** 估算字节数 */
  bytes: number;
  /** 帧种类 */
  kind: 'snapshot' | 'op' | 'state';
  /** 服务端分配的确认游标（未确认帧在 ack 前必须保留） */
  cursor?: number;
}

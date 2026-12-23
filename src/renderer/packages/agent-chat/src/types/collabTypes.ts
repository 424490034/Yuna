/** 协作会话共享渲染侧类型（与主进程 RPC 响应保持字段一致）。 */

/** 共享范围 */
export type CollabShareScope = 'session' | 'room';

/** 宿主等待的输入类型：权限审批、提问作答或其它对话框 */
export type CollabInputKind = 'approval' | 'ask' | 'dialog';

/** 房间视图 */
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
	/** 参与者数量 */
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
	relayStatus: string;
	/** 宿主是否存在等待作答的挂起请求（老视图缺省，按 false 处理） */
	inputRequired?: boolean;
	/** 宿主最紧迫的等待类型（无挂起时为 null） */
	inputKind?: CollabInputKind | null;
}

/** guest 视图 */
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

/** 共享范围联合 */
export type CollabFrameScope = 'session' | 'room';

/** 会话消息内容块（渲染层只读取可展示字段） */
export type CollabMessageBlock =
	| { type: 'text'; text: string }
	| { type: 'thinking'; text: string }
	| { type: 'tool-call'; toolCallId: string; toolName: string; input?: unknown }
	| { type: 'tool-result'; toolCallId: string; toolName: string; output?: unknown }
	| { type: 'image'; mediaType: string; data?: string }
	| { type: 'image-ref'; relPath: string; sha256?: string }
	| { type: 'file-ref'; relPath: string; isDir?: boolean }
	| { type: 'compaction'; summary: string; tokensBefore?: number };

/** 会话条目（渲染层只读取消息展示字段） */
export interface CollabMessageEntry {
	/** 条目 id */
	id?: string;
	/** 父条目 id */
	parentId?: string | null;
	/** 时间戳 */
	timestamp?: number;
	/** 条目类型 */
	kind?: string;
	/** 消息角色 */
	role?: string;
	/** 纯文本正文 */
	content?: string;
	/** 结构化内容块 */
	blocks?: CollabMessageBlock[];
}

/** 增量操作 */
export interface CollabOpFrame {
	/** 全局序号 */
	seq: number;
	/** 操作类型 */
	kind: 'entry-append' | 'scope-update';
	/** 条目 id */
	entryId?: string;
	/** 会话条目 */
	entry?: CollabMessageEntry;
	/** 共享范围 */
	scope?: CollabFrameScope;
}

/** 协作帧公共字段 */
interface CollabFrameBase {
	/** 协议版本 */
	v: number;
	/** 会话标识 */
	sessionId: string;
	/** 帧序号 */
	seq: number;
}

/** v3 写令牌帧（令牌只在主进程比较，渲染层不落库） */
export interface CollabWriteTokenFrame extends CollabFrameBase {
	/** 写令牌帧 */
	t: 'write-token';
	/** 写令牌（渲染层只读，不写入状态） */
	token: string;
}

/** v3 追问帧（guest 请求宿主在后续轮追加一次追问） */
export interface CollabFollowUpFrame extends CollabFrameBase {
	/** 追问帧 */
	t: 'follow-up';
	/** 追问唯一标识 */
	followUpId: string;
	/** 追问内容 */
	text: string;
	/** 创建时间 */
	createdAt: number;
	/** 过期时间（0 表示不过期） */
	expiresAt: number;
}

/** v3 专属帧 */
export type CollabV3Frame = CollabWriteTokenFrame | CollabFollowUpFrame;

/** host 下行帧联合（与主进程一致，包含 v3 专属帧） */
export type CollabHostFrame =
	| CollabV3Frame
	| (CollabFrameBase & {
			t: 'welcome';
			roomId: string;
			entryCount: number;
			snapshotDigest: string;
			readOnly: boolean;
			displayName: string;
			baseSeq: number;
			/** 该 guest 协商出的协议版本（v3 写权限入口判定用） */
			protocolVersion?: number;
			/** 宿主是否要求 guest 出示写令牌 */
			writeTokenRequired?: boolean;
	  })
	| (CollabFrameBase & {
			t: 'snapshot-chunk';
			chunkIndex: number;
			chunkCount: number;
			entries: CollabMessageEntry[];
			digest: string;
			final: boolean;
	  })
	| (CollabFrameBase & { t: 'op'; op: CollabOpFrame })
	| (CollabFrameBase & {
			t: 'state';
			participants: number;
			scope: CollabFrameScope;
			/** 宿主是否存在等待作答的挂起请求（老宿主缺省，按 false 处理） */
			inputRequired?: boolean;
			/** 宿主最紧迫的等待类型（仅 inputRequired 为真时下发） */
			inputKind?: CollabInputKind;
			/** 等待请求的简短标题（仅 inputRequired 为真时下发） */
			waitingTitle?: string;
	  })
	| (CollabFrameBase & { t: 'bye'; reason: string })
	| (CollabFrameBase & { t: 'error'; code: string; message: string; resync?: boolean });

/** 协作 RPC 请求体 */
export interface CollabRpcBody {
	/** 动作 */
	action: string;
	/** 服务端签发的连接令牌 */
	connectionToken?: string;
	/** host 或 guest 标识（仅加入时作为 guest 身份） */
	actorId?: string;
	/** 会话标识 */
	sessionId?: string;
	/** 房间标识 */
	roomId?: string;
	/** guest 标识 */
	guestId?: string;
	/** 显示名 */
	displayName?: string;
	/** 房间口令 */
	passphrase?: string;
	/** 是否只读 */
	readOnly?: boolean;
	/** 共享范围 */
	scope?: CollabShareScope;
	/** 已收到最大序号 */
	afterSeq?: number;
	/** 客户端已确认游标 */
	ackCursor?: number;
	/** relay 地址 */
	relayUrl?: string;
	/** relay 令牌 */
	relayToken?: string;
	/** 期望写令牌（仅内存持有，不落盘） */
	writeToken?: string;
}

/** 协作 RPC 响应 */
export interface CollabRpcResponse {
	/** 是否成功 */
	ok: boolean;
	/** 房间视图 */
	room?: CollabRoomView;
	/** host 标识 */
	hostId?: string;
	/** guest 视图 */
	guest?: CollabGuestView;
	/** host 视角的 guest 列表 */
	guests?: CollabGuestView[];
	/** 帧列表 */
	frames?: CollabHostFrame[];
	/** 服务端签发的连接令牌 */
	connectionToken?: string;
	/** 当前角色 */
	role?: 'host' | 'guest';
	/** 是否要求重同步 */
	resync?: boolean;
	/** 下一次确认游标 */
	nextCursor?: number;
	/** 自动重加入状态（relay guest） */
	rejoinState?: 'active' | 'exhausted';
	/** 当前窗口已用自动重加入次数（relay guest） */
	rejoinAttempts?: number;
	/** 当前窗口剩余自动重加入次数（relay guest） */
	rejoinRemaining?: number;
	/** 错误码 */
	code?: string;
	/** 错误描述 */
	error?: string;
}

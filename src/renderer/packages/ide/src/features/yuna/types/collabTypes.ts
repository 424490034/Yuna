/** 协作会话共享渲染侧类型（与主进程 RPC 响应保持字段一致）。 */

/** 共享范围 */
export type CollabShareScope = 'session' | 'room';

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
}

/** 协作帧（渲染层只读取类型/序号，不透传业务字段） */
export interface CollabFrameView {
	/** 帧类型 */
	t: string;
	/** 帧序号 */
	seq: number;
}

/** 协作 RPC 请求体 */
export interface CollabRpcBody {
	/** 动作 */
	action: string;
	/** host 或 guest 标识 */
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
	/** relay 地址 */
	relayUrl?: string;
	/** relay 令牌 */
	relayToken?: string;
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
	/** 帧列表 */
	frames?: CollabFrameView[];
	/** 当前角色 */
	role?: 'host' | 'guest';
	/** 是否要求重同步 */
	resync?: boolean;
	/** 错误码 */
	code?: string;
	/** 错误描述 */
	error?: string;
}

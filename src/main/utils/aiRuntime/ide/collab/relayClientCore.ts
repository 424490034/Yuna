/**
 * 可选 relay 客户端：配置校验、host/guest 双角色、连接状态与重连。
 * 未配置时完全不连接；连接失败也只影响 relay 状态，不阻塞本地房间。
 */
import { collabFail, collabOk, type CollabFrame, type CollabResult } from './types';
import { buildRoomVerifier, deriveRoomKey, sealJson } from './cryptoCore';
import { validateFrame } from './protocolFrameValidate';
import {
  COLLAB_RELAY_PROTOCOL_VERSION,
  buildRelayFrameMessage,
  decodeRelayPayload,
  isRelayMessageForRoom,
  isRelayMessageForSelf,
  parseRelayMessage,
  validateRelayFrameScope,
  type CollabRelayFrameMessage,
  type CollabRelayInbound,
  type CollabRelayJoinMessage,
  type CollabRelayLeaveMessage,
  type CollabRelayOutbound,
  type CollabRelayRole,
} from './relayProtocolCore';
import {
  RELAY_RETRY_BASE_MS,
  RELAY_RETRY_MAX_MS,
  RelayRetry as RelayBackoff,
} from './relayRetryCore';
import {
  COLLAB_PREFERRED_PROTOCOL_VERSION,
  COLLAB_PROTOCOL_VERSION_V1,
  capabilitiesForVersion,
  isSupportedProtocolVersion,
  negotiateCollabProtocol,
  normalizeCapabilityList,
  serializeProtocolDescriptor,
  type CollabNegotiatedProtocol,
  type CollabProtocolCapability,
  type CollabProtocolVersion,
} from './protocolVersionCore';
import {
  COLLAB_FOLLOW_UP_DEFAULT_TTL_MS,
  CollabV3FrameState,
  buildFollowUpFrame,
  buildWriteTokenFrame,
  checkV3FrameAllowed,
  isCollabV3Frame,
} from './v3FrameCore';

/** relay 重连退避器（host/guest 共用的指数退避 ±25% 抖动） */
export { RelayBackoff };

/** relay 配置 */
export interface CollabRelayConfig {
  /** ws/wss 地址 */
  url: string;
  /** 可选访问令牌（不会拼进 URL） */
  token?: string;
}

/** relay 状态 */
export type CollabRelayStatus =
  | 'disabled'
  | 'unsupported'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

/** 可注入的 socket 抽象（测试不触网） */
export interface RelaySocketLike {
  /** 发送文本帧 */
  send(data: string): void;
  /** 关闭连接 */
  close(): void;
  /** 连接建立回调 */
  onopen: (() => void) | null;
  /** 连接关闭回调 */
  onclose: (() => void) | null;
  /** 连接错误回调 */
  onerror: (() => void) | null;
  /** 消息回调 */
  onmessage: ((event: { data: unknown }) => void) | null;
}

/** socket 工厂 */
export type RelaySocketFactory = (url: string) => RelaySocketLike;

/** relay 房间绑定 */
export interface CollabRelayRoomBinding {
  /** 房间标识 */
  roomId: string;
  /** 本地参与者标识 */
  senderId: string;
  /** 本地角色 */
  role: CollabRelayRole;
  /** 显示名（guest 加入时携带） */
  displayName?: string;
  /** 房间口令派生密钥（host 或已派生 guest） */
  key?: Buffer;
  /** 房间盐（host 提供，guest 用于派生密钥） */
  salt?: string;
  /** 口令校验值 */
  verifier?: string;
  /** guest 房间口令（收到盐后派生密钥） */
  passphrase?: string;
  /** 本端协作协议版本（缺省为首选 v3） */
  protocolVersion?: number;
  /** 本端声明的协作能力（缺省按协议版本推导） */
  capabilities?: readonly CollabProtocolCapability[];
  /** 期望的写令牌（仅内存持有，用于校验对端 write-token 帧，绝不落盘或日志） */
  writeToken?: string;
}

/** relay 对端视图 */
export interface CollabRelayPeer {
  /** 对端标识 */
  peerId: string;
  /** 对端角色 */
  role: CollabRelayRole;
  /** 显示名 */
  displayName: string;
  /** 最近活跃时间 */
  lastSeenAt: number;
}

/** relay 帧元信息 */
export interface CollabRelayFrameMeta {
  /** 发送者标识 */
  senderId: string;
  /** 发送者角色 */
  role: CollabRelayRole;
  /** 是否密封传输 */
  sealed: boolean;
}

/** relay 事件回调 */
export interface CollabRelayClientEvents {
  /** 连接状态变化 */
  onStatus?: (status: CollabRelayStatus) => void;
  /** 收到合法协作帧 */
  onFrame?: (frame: CollabFrame, meta: CollabRelayFrameMeta) => void;
  /** 对端加入 */
  onPeer?: (peer: CollabRelayPeer) => void;
  /** 对端离开 */
  onPeerLeft?: (peerId: string) => void;
  /** 协议/连接错误 */
  onError?: (code: string, message: string) => void;
  /** 连接建立（isReconnect 表示断线重连） */
  onOpen?: (isReconnect: boolean) => void;
}

/** 重连基础退避毫秒（1s 起） */
export const RELAY_RECONNECT_BASE_MS = RELAY_RETRY_BASE_MS;

/** 重连最大退避毫秒（30s 封顶） */
export const RELAY_RECONNECT_MAX_MS = RELAY_RETRY_MAX_MS;

/** 校验 relay 配置；空 URL 表示未启用 */
export function normalizeRelayConfig(input: { url?: unknown; token?: unknown }): CollabResult<CollabRelayConfig | undefined> {
  const rawUrl = typeof input.url === 'string' ? input.url.trim() : '';
  if (!rawUrl) {
    return collabOk(undefined);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return collabFail('relay-invalid', 'relay 地址不是合法 URL');
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    return collabFail('relay-invalid', 'relay 地址必须使用 ws:// 或 wss://');
  }
  if (parsed.username || parsed.password) {
    return collabFail('relay-invalid', 'relay 地址不能携带账号信息');
  }
  if (parsed.protocol === 'ws:' && !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) {
    return collabFail('relay-invalid', '非本机 relay 必须使用 wss://');
  }
  const token = typeof input.token === 'string' ? input.token.trim().slice(0, 512) : '';
  return collabOk({ url: parsed.toString(), ...(token ? { token } : {}) });
}

/** 使用全局 WebSocket 创建连接 */
function createDefaultSocket(url: string): RelaySocketLike | null {
  if (typeof WebSocket === 'undefined') {
    return null;
  }
  return new WebSocket(url) as unknown as RelaySocketLike;
}

/** 将未知消息数据转为文本 */
function toMessageText(data: unknown): string | null {
  if (typeof data === 'string') {
    return data;
  }
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  return null;
}

/** relay 客户端 */
export class CollabRelayClient {
  private readonly config: CollabRelayConfig;
  private readonly socketFactory: RelaySocketFactory;
  private socket: RelaySocketLike | null = null;
  private currentStatus: CollabRelayStatus = 'disabled';
  private closed = false;
  private binding: CollabRelayRoomBinding | null = null;
  private events: CollabRelayClientEvents = {};
  private readonly reconnectRetry = new RelayBackoff();
  private reconnectAttempts = 0;
  private autoReconnectPaused = false;
  private hasConnectedOnce = false;
  private hostId: string | null = null;
  private sessionId: string | null = null;
  private droppedHostFrames = 0;
  private readonly peers = new Map<string, CollabRelayPeer>();
  private advertisedVersion: CollabProtocolVersion = COLLAB_PREFERRED_PROTOCOL_VERSION;
  private advertisedCapabilities: CollabProtocolCapability[] = capabilitiesForVersion(
    COLLAB_PREFERRED_PROTOCOL_VERSION,
  );
  private negotiated: CollabNegotiatedProtocol | null = null;
  private readonly peerProtocols = new Map<string, CollabNegotiatedProtocol>();
  private readonly rejectedPeers = new Set<string>();
  private readonly inboundV3State = new CollabV3FrameState();
  private readonly outboundV3State = new CollabV3FrameState();
  private v3Seq = 0;

  constructor(config: CollabRelayConfig, socketFactory?: RelaySocketFactory, events?: CollabRelayClientEvents) {
    this.config = config;
    this.socketFactory =
      socketFactory ??
      (url => {
        const socket = createDefaultSocket(url);
        if (!socket) {
          throw new Error('当前运行环境不支持 WebSocket');
        }
        return socket;
      });
    this.events = events ?? {};
  }

  /** 当前状态 */
  get status(): CollabRelayStatus {
    return this.currentStatus;
  }

  /** 已丢弃的伪造/漂移 host 帧数量（观测用） */
  get hostFrameDropCount(): number {
    return this.droppedHostFrames;
  }

  /** 当前协商出的协议版本（未协商时为已声明版本） */
  get protocolVersion(): CollabProtocolVersion {
    return this.negotiated?.version ?? this.advertisedVersion;
  }

  /** 当前协商出的共同能力（未协商时为已声明能力） */
  get protocolCapabilities(): readonly CollabProtocolCapability[] {
    return this.negotiated?.capabilities ?? this.advertisedCapabilities;
  }

  /** 最近一次协商结果（未协商时为 null） */
  get negotiatedProtocol(): CollabNegotiatedProtocol | null {
    return this.negotiated;
  }

  /** 查询指定对端的协商结果 */
  peerProtocol(peerId: string): CollabNegotiatedProtocol | undefined {
    return this.peerProtocols.get(peerId);
  }

  /** 读取已派生的房间密钥材料（仅主进程内存使用，禁止写日志或响应） */
  resolvedKeyMaterial(): { key: Buffer; salt?: string; verifier?: string } | null {
    const binding = this.binding;
    if (!binding || !binding.key) {
      return null;
    }
    return {
      key: binding.key,
      ...(binding.salt ? { salt: binding.salt } : {}),
      ...(binding.verifier ? { verifier: binding.verifier } : {}),
    };
  }

  /** 设置房间绑定（host/guest 角色）并初始化声明的协议版本与能力 */
  setBinding(binding: CollabRelayRoomBinding): void {
    this.binding = binding;
    this.advertisedVersion = isSupportedProtocolVersion(binding.protocolVersion)
      ? binding.protocolVersion
      : COLLAB_PREFERRED_PROTOCOL_VERSION;
    const normalized = normalizeCapabilityList(binding.capabilities, this.advertisedVersion);
    this.advertisedCapabilities = normalized.ok
      ? normalized.value
      : capabilitiesForVersion(this.advertisedVersion);
    this.inboundV3State.reset();
    this.outboundV3State.reset();
    this.v3Seq = 0;
  }

  /** 更新事件回调（构造后可再注入） */
  setEvents(events: CollabRelayClientEvents): void {
    this.events = events;
  }

  /** 当前已发现的对端 */
  peerViews(): CollabRelayPeer[] {
    return [...this.peers.values()];
  }

  /** 建立连接；未配置时保持 disabled，不产生副作用 */
  connect(): CollabRelayStatus {
    if (this.closed) {
      return this.currentStatus;
    }
    if (this.currentStatus === 'connecting' || this.currentStatus === 'connected' || this.currentStatus === 'reconnecting') {
      return this.currentStatus;
    }
    this.reconnectAttempts = 0;
    return this.openSocket(false);
  }

  /** 本轮是否处于重连计时中 */
  get reconnecting(): boolean {
    return this.reconnectRetry.pending;
  }

  /** 自动重连是否已被暂停 */
  get reconnectPaused(): boolean {
    return this.autoReconnectPaused;
  }

  /** 暂停自动重连并断开当前 socket（预算耗尽时使用，后续仍可手动恢复） */
  pauseReconnect(): void {
    if (this.closed) {
      return;
    }
    this.autoReconnectPaused = true;
    this.clearReconnectTimer();
    this.detachSocket();
    this.setStatus('error');
  }

  /** 恢复自动重连并重新建立连接（用户手动重试时使用） */
  resumeReconnect(): CollabRelayStatus {
    if (this.closed) {
      return this.currentStatus;
    }
    this.autoReconnectPaused = false;
    this.reconnectAttempts = 0;
    if (this.socket) {
      return this.currentStatus;
    }
    return this.openSocket(true);
  }

  /** 转发协作帧；有房间密钥时 AES-GCM 密封，relay 只看到密文 */
  sendFrame(frame: CollabFrame, key?: Buffer): boolean {
    if (this.binding) {
      return this.publishFrame(frame, key ? { key } : {});
    }
    if (!key) {
      return this.send({ type: 'frame', payload: JSON.stringify(frame) });
    }
    return this.send({ type: 'frame', sealed: true, payload: sealJson(key, frame) });
  }

  /** 发布协作帧（host 广播或 guest 上行） */
  publishFrame(frame: CollabFrame, options?: { key?: Buffer; targetId?: string }): boolean {
    const binding = this.binding;
    if (!binding) {
      return this.sendFrame(frame, options?.key);
    }
    const key = options?.key ?? this.resolveOutboundKey();
    if (binding.passphrase || binding.key) {
      if (!key) {
        return false;
      }
      return this.send(
        buildRelayFrameMessage({
          roomId: binding.roomId,
          senderId: binding.senderId,
          role: binding.role,
          payload: sealJson(key, frame),
          sealed: true,
          ...(binding.salt ? { salt: binding.salt } : {}),
          ...(binding.verifier ? { verifier: binding.verifier } : {}),
          ...(options?.targetId ? { targetId: options.targetId } : {}),
        }),
      );
    }
    return this.send(
      buildRelayFrameMessage({
        roomId: binding.roomId,
        senderId: binding.senderId,
        role: binding.role,
        payload: JSON.stringify(frame),
        ...(options?.targetId ? { targetId: options.targetId } : {}),
      }),
    );
  }

  /** 请求房主重发快照（仅 guest 使用） */
  requestResync(fromSeq: number): boolean {
    const binding = this.binding;
    if (!binding || binding.role !== 'guest') {
      return false;
    }
    return this.publishFrame({
      v: COLLAB_RELAY_PROTOCOL_VERSION,
      sessionId: this.sessionId ?? binding.roomId,
      seq: Math.max(0, Math.floor(fromSeq)),
      t: 'resync',
      fromSeq: Math.max(0, Math.floor(fromSeq)),
    });
  }

  /** 发送 v3 写令牌帧；仅在协商为 v3 且启用 writeToken 能力时发送 */
  sendWriteToken(token: string): CollabResult<true> {
    const gate = checkV3FrameAllowed(this.negotiated, 'write-token');
    if (!gate.ok) {
      return gate;
    }
    const frame = buildWriteTokenFrame({
      sessionId: this.currentSessionId(),
      seq: this.nextV3Seq(),
      token,
    });
    const validated = validateFrame(frame);
    if (!validated.ok) {
      return validated;
    }
    return this.publishV3Frame(frame);
  }

  /** 发送 v3 追问帧；仅在协商为 v3 且启用 followUp 能力时发送，重复/过期本地拒绝 */
  sendFollowUp(input: {
    /** 追问唯一标识 */
    followUpId: string;
    /** 追问内容 */
    text: string;
    /** 创建时间（缺省取当前时间） */
    createdAt?: number;
    /** 过期时间（缺省按默认存活时长推导） */
    expiresAt?: number;
  }): CollabResult<true> {
    const gate = checkV3FrameAllowed(this.negotiated, 'follow-up');
    if (!gate.ok) {
      return gate;
    }
    const createdAt = input.createdAt ?? Date.now();
    const expiresAt = input.expiresAt ?? createdAt + COLLAB_FOLLOW_UP_DEFAULT_TTL_MS;
    const frame = buildFollowUpFrame({
      sessionId: this.currentSessionId(),
      seq: this.nextV3Seq(),
      followUpId: input.followUpId,
      text: input.text,
      createdAt,
      expiresAt,
    });
    const validated = validateFrame(frame);
    if (!validated.ok) {
      return validated;
    }
    const accepted = this.outboundV3State.acceptFollowUp(frame);
    if (!accepted.ok) {
      return accepted;
    }
    const sent = this.publishV3Frame(frame);
    if (!sent.ok) {
      // info 发送失败时回滚去重登记，允许重试同一追问标识
      this.outboundV3State.forgetFollowUp(frame.followUpId);
    }
    return sent;
  }

  /** 撤销传输层已登记的入站追问（宿主业务拒绝时回滚，允许重试同一标识） */
  forgetInboundFollowUp(followUpId: string): void {
    this.inboundV3State.forgetFollowUp(followUpId);
  }

  /** 发送 JSON 消息；未连接时返回 false */
  send(value: unknown): boolean {
    if (this.currentStatus !== 'connected' || !this.socket) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(value));
      return true;
    } catch {
      this.currentStatus = 'error';
      return false;
    }
  }

  /** 断开连接（幂等） */
  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.currentStatus = 'disabled';
    this.clearReconnectTimer();
    this.detachSocket();
    this.emitStatus();
  }

  /** 可对外展示的非敏感状态（不含 token 与完整 URL 查询串） */
  describe(): { enabled: boolean; status: CollabRelayStatus; origin: string } {
    let origin = '';
    try {
      const parsed = new URL(this.config.url);
      origin = `${parsed.protocol}//${parsed.host}`;
    } catch {
      origin = '';
    }
    return { enabled: true, status: this.currentStatus, origin };
  }

  /** 打开一个新的 socket */
  private openSocket(isReconnect: boolean): CollabRelayStatus {
    if (this.closed) {
      return this.currentStatus;
    }
    let socket: RelaySocketLike;
    try {
      socket = this.socketFactory(this.config.url);
    } catch {
      this.currentStatus = 'unsupported';
      this.emitStatus();
      return this.currentStatus;
    }
    this.socket = socket;
    this.setStatus('connecting');
    socket.onopen = () => {
      if (this.closed || this.socket !== socket) {
        return;
      }
      this.setStatus('connected');
      this.reconnectAttempts = 0;
      if (this.config.token) {
        this.send({ type: 'auth', token: this.config.token });
      }
      this.sendJoin();
      const wasReconnect = isReconnect || this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.events.onOpen?.(wasReconnect);
    };
    socket.onclose = () => {
      if (this.closed || this.socket !== socket) {
        return;
      }
      this.socket = null;
      this.scheduleReconnect();
    };
    socket.onerror = () => {
      if (this.closed || this.socket !== socket) {
        return;
      }
      this.scheduleReconnect();
    };
    socket.onmessage = event => {
      if (this.closed || this.socket !== socket) {
        return;
      }
      this.handleMessage(event.data);
    };
    return this.currentStatus;
  }

  /** 发送加入房间消息 */
  private sendJoin(): void {
    const binding = this.binding;
    if (!binding) {
      return;
    }
    const descriptor = serializeProtocolDescriptor({
      protocolVersion: this.advertisedVersion,
      capabilities: [...this.advertisedCapabilities],
    });
    const message: CollabRelayJoinMessage = {
      v: COLLAB_RELAY_PROTOCOL_VERSION,
      type: 'join',
      roomId: binding.roomId,
      senderId: binding.senderId,
      role: binding.role,
      ...(binding.displayName ? { displayName: binding.displayName } : {}),
      protocolVersion: descriptor.protocolVersion,
      capabilities: descriptor.capabilities,
    };
    this.send(message);
  }

  /** 处理下行消息 */
  private handleMessage(data: unknown): void {
    const text = toMessageText(data);
    if (!text) {
      this.events.onError?.('invalid-frame', 'relay 消息不是文本帧');
      return;
    }
    const parsed = parseRelayMessage(text);
    if (!parsed.ok) {
      // info 版本不被支持时，即使消息体解析失败也要锁定发送者，防止其绕过握手继续发帧
      this.rejectUnsupportedSender(text, parsed.code);
      this.events.onError?.(parsed.code, parsed.message);
      return;
    }
    const message = parsed.value;
    const binding = this.binding;
    if (binding && !isRelayMessageForRoom(message, binding.roomId)) {
      this.events.onError?.('invalid-field', 'relay 消息房间号不匹配');
      return;
    }
    if (binding && !isRelayMessageForSelf(message, binding.senderId)) {
      return;
    }
    switch (message.type) {
      case 'peer-joined': {
        const negotiation = this.negotiatePeer(message.protocolVersion, message.capabilities);
        if (!negotiation.ok) {
          // info 协商失败的对端整体拒绝，后续帧一律丢弃，避免绕过降级
          this.rejectedPeers.add(message.senderId);
          this.peerProtocols.delete(message.senderId);
          this.peers.delete(message.senderId);
          this.events.onError?.(negotiation.code, negotiation.message);
          return;
        }
        this.rejectedPeers.delete(message.senderId);
        this.peerProtocols.set(message.senderId, negotiation.value);
        this.negotiated = negotiation.value;
        this.rememberPeer({
          peerId: message.senderId,
          role: message.role,
          displayName: message.displayName ?? message.senderId,
          lastSeenAt: Date.now(),
        });
        return;
      }
      case 'peer-left':
        this.peers.delete(message.senderId);
        this.peerProtocols.delete(message.senderId);
        this.rejectedPeers.delete(message.senderId);
        this.events.onPeerLeft?.(message.senderId);
        return;
      case 'error':
        this.events.onError?.(message.code, message.message);
        return;
      case 'welcome': {
        if (message.protocolVersion === undefined && message.capabilities === undefined) {
          return;
        }
        const negotiation = this.negotiatePeer(message.protocolVersion, message.capabilities);
        if (!negotiation.ok) {
          this.events.onError?.(negotiation.code, negotiation.message);
          return;
        }
        this.negotiated = negotiation.value;
        return;
      }
      case 'frame':
        this.handleFrameMessage(message);
        return;
      default:
        return;
    }
  }

  /** 解析失败且为版本问题时，从原始消息中锁定发送者 id，后续帧直接丢弃 */
  private rejectUnsupportedSender(raw: string, code: string): void {
    if (code !== 'unsupported-version') {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return;
    }
    const senderId = (parsed as Record<string, unknown>).senderId;
    if (typeof senderId === 'string' && senderId.length > 0) {
      this.rejectedPeers.add(senderId);
    }
  }

  /** 按对端声明的版本与能力执行协商；缺省版本按 v1 基线兼容旧对端 */
  private negotiatePeer(
    protocolVersion: number | undefined,
    capabilities: readonly CollabProtocolCapability[] | undefined,
  ): CollabResult<CollabNegotiatedProtocol> {
    return negotiateCollabProtocol({
      localVersion: this.advertisedVersion,
      peerVersion: protocolVersion ?? COLLAB_PROTOCOL_VERSION_V1,
      localCapabilities: this.advertisedCapabilities,
      peerCapabilities: capabilities,
    });
  }

  /** 处理帧消息：角色/发送者/密钥/房间边界全部校验后再交给业务层 */
  private handleFrameMessage(message: CollabRelayFrameMessage): void {
    const binding = this.binding;
    if (!binding) {
      return;
    }
    if (message.senderId === binding.senderId) {
      return;
    }
    if (this.rejectedPeers.has(message.senderId)) {
      // info 协商失败的对端帧直接丢弃
      return;
    }
    if (binding.role === 'host' && message.role !== 'guest') {
      this.events.onError?.('invalid-field', 'host 只接受 guest 上行帧');
      return;
    }
    if (binding.role === 'guest') {
      // info 握手阶段同样要求 role=host；首个合法 host 帧固定 hostId，之后只接受同一发送者
      if (message.role !== 'host') {
        this.droppedHostFrames += 1;
        this.events.onError?.('invalid-field', 'guest 只接受 host 下行帧');
        return;
      }
      if (this.hostId && this.hostId !== message.senderId) {
        this.droppedHostFrames += 1;
        this.events.onError?.('forbidden', 'host 发送者与已绑定身份不一致');
        return;
      }
    }
    const key = this.resolveInboundKey(message);
    if (!key.ok) {
      this.events.onError?.(key.code, key.message);
      return;
    }
    const decoded = decodeRelayPayload(message, key.value);
    if (!decoded.ok) {
      this.events.onError?.(decoded.code, decoded.message);
      return;
    }
    const frame = decoded.value;
    // info v3 专属帧必须先经过握手声明完成协商，禁止用首帧版本推断绕过协商
    if (isCollabV3Frame(frame) && !this.peerProtocols.has(message.senderId)) {
      this.events.onError?.('unsupported-version', '未完成 v3 协商，v3 专属帧已拒绝');
      return;
    }
    // info 未收到握手声明时以该发送者首帧版本作为降级依据，逐发送者记录，避免跨对端污染
    if (!this.peerProtocols.has(message.senderId)) {
      const negotiation = this.negotiatePeer(frame.v, undefined);
      if (!negotiation.ok) {
        this.events.onError?.(negotiation.code, negotiation.message);
        return;
      }
      this.peerProtocols.set(message.senderId, negotiation.value);
      this.negotiated = negotiation.value;
    }
    const peerNegotiated = this.peerProtocols.get(message.senderId);
    const enforcedVersion = peerNegotiated?.version ?? COLLAB_PROTOCOL_VERSION_V1;
    if (frame.v > enforcedVersion) {
      // info 已降级到低版本后拒绝高版本帧，防止绕过协商强上 v3 能力
      this.events.onError?.(
        'unsupported-version',
        `帧协议版本 ${frame.v} 高于已协商版本 ${enforcedVersion}`,
      );
      return;
    }
    if (isCollabV3Frame(frame)) {
      const allowed = checkV3FrameAllowed(peerNegotiated ?? null, frame.t);
      if (!allowed.ok) {
        this.events.onError?.(allowed.code, allowed.message);
        return;
      }
      if (frame.t === 'follow-up') {
        const accepted = this.inboundV3State.acceptFollowUp(frame);
        if (!accepted.ok) {
          this.events.onError?.(accepted.code, accepted.message);
          return;
        }
      } else if (frame.t === 'write-token') {
        const accepted = this.inboundV3State.acceptWriteToken(frame, binding.writeToken);
        if (!accepted.ok) {
          this.events.onError?.(accepted.code, accepted.message);
          return;
        }
      }
    }
    if (frame.t === 'welcome') {
      this.sessionId = frame.sessionId;
    }
    const scope = validateRelayFrameScope(frame, {
      roomId: binding.roomId,
      ...(this.sessionId ? { sessionId: this.sessionId } : {}),
    });
    if (!scope.ok) {
      this.events.onError?.(scope.code, scope.message);
      return;
    }
    if (binding.role === 'guest') {
      // info 仅首个合法 host 帧固定 hostId，后续帧无法再改写 host 身份
      if (!this.hostId) {
        this.hostId = message.senderId;
      }
      this.rememberPeer({
        peerId: message.senderId,
        role: 'host',
        displayName: message.senderId,
        lastSeenAt: Date.now(),
      });
    } else if (!this.peers.has(message.senderId)) {
      if (frame.t !== 'hello') {
        this.events.onError?.('forbidden', '未完成握手的 guest 帧已拒绝');
        return;
      }
      this.rememberPeer({
        peerId: message.senderId,
        role: 'guest',
        displayName: frame.t === 'hello' ? frame.displayName : message.senderId,
        lastSeenAt: Date.now(),
      });
    }
    this.events.onFrame?.(frame, { senderId: message.senderId, role: message.role, sealed: Boolean(message.sealed) });
  }

  /** 当前会话标识（未收到 welcome 时回落到房间标识） */
  private currentSessionId(): string {
    return this.sessionId ?? this.binding?.roomId ?? '';
  }

  /** 分配 v3 帧序号 */
  private nextV3Seq(): number {
    this.v3Seq += 1;
    return this.v3Seq;
  }

  /** 发布 v3 帧并按连接结果返回 */
  private publishV3Frame(frame: CollabFrame): CollabResult<true> {
    const sent = this.binding ? this.publishFrame(frame) : this.sendFrame(frame);
    return sent
      ? collabOk(true)
      : collabFail('session-unavailable', 'relay 未连接，v3 帧未发送');
  }

  /** 计算上行帧密钥 */
  private resolveOutboundKey(): Buffer | undefined {
    const binding = this.binding;
    if (!binding) {
      return undefined;
    }
    if (binding.key) {
      return binding.key;
    }
    if (binding.passphrase && binding.salt) {
      const key = deriveRoomKey(binding.passphrase, binding.salt);
      binding.key = key;
      return key;
    }
    return undefined;
  }

  /** 解析下行帧密钥（guest 可依据盐与口令派生） */
  private resolveInboundKey(message: CollabRelayFrameMessage): CollabResult<Buffer | undefined> {
    const binding = this.binding;
    if (!binding) {
      return collabOk(undefined);
    }
    const expectsSealed = Boolean(binding.passphrase || binding.key);
    if (!message.sealed) {
      return expectsSealed
        ? collabFail('invalid-passphrase', '房间已设置口令，必须使用密封帧')
        : collabOk(undefined);
    }
    if (binding.key) {
      return collabOk(binding.key);
    }
    if (!binding.passphrase) {
      return collabFail('invalid-passphrase', '收到密封帧但本地没有房间口令');
    }
    if (!message.salt) {
      return collabFail('invalid-field', '密封帧缺少房间盐');
    }
    const key = deriveRoomKey(binding.passphrase, message.salt);
    if (message.verifier && buildRoomVerifier(key) !== message.verifier) {
      return collabFail('invalid-passphrase', '房间口令校验失败');
    }
    binding.key = key;
    binding.salt = message.salt;
    if (message.verifier) {
      binding.verifier = message.verifier;
    }
    return collabOk(key);
  }

  /** 记录对端 */
  private rememberPeer(peer: CollabRelayPeer): void {
    const existing = this.peers.get(peer.peerId);
    this.peers.set(peer.peerId, { ...peer, lastSeenAt: Date.now() });
    if (!existing || existing.displayName !== peer.displayName || existing.role !== peer.role) {
      this.events.onPeer?.(this.peers.get(peer.peerId) as CollabRelayPeer);
    }
  }

  /** 解绑并关闭当前 socket（不改变生命周期与自动重连开关） */
  private detachSocket(): void {
    const socket = this.socket;
    this.socket = null;
    if (!socket) {
      return;
    }
    socket.onopen = null;
    socket.onclose = null;
    socket.onerror = null;
    socket.onmessage = null;
    try {
      socket.close();
    } catch {
      // 关闭失败不影响本地功能
    }
  }

  /** 安排有界退避重连（共享 RelayBackoff：1s 起、30s 封顶、±25% 抖动） */
  private scheduleReconnect(): void {
    if (this.closed || this.autoReconnectPaused || this.reconnectRetry.pending) {
      return;
    }
    this.setStatus('reconnecting');
    const attempt = this.reconnectAttempts;
    this.reconnectAttempts += 1;
    this.reconnectRetry.schedule(attempt, () => {
      if (!this.closed) {
        this.openSocket(true);
      }
    });
  }

  /** 清除重连计时器 */
  private clearReconnectTimer(): void {
    this.reconnectRetry.clear();
  }

  /** 更新状态并通知 */
  private setStatus(status: CollabRelayStatus): void {
    if (this.currentStatus === status) {
      return;
    }
    this.currentStatus = status;
    this.emitStatus();
  }

  /** 发出状态事件 */
  private emitStatus(): void {
    this.events.onStatus?.(this.currentStatus);
  }
}

/** 未配置 relay 时的占位状态 */
export function relayDisabledStatus(): { enabled: false; status: 'disabled'; origin: '' } {
  return { enabled: false, status: 'disabled', origin: '' };
}

/** 测试用：构造 guest 离开消息 */
export function buildRelayLeave(roomId: string, senderId: string): CollabRelayLeaveMessage {
  return { v: COLLAB_RELAY_PROTOCOL_VERSION, type: 'leave', roomId, senderId };
}

/** 测试用：导出上行消息类型 */
export type { CollabRelayInbound, CollabRelayOutbound };

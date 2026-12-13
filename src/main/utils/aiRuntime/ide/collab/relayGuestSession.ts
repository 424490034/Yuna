/**
 * relay guest 会话：通过 relay 接收 host 发布的快照与增量，复用本地 guest 队列语义。
 * 网络层可注入 socket 工厂，测试不触网。
 */
import type { EventEmitter } from 'node:events';
import type { CollabRoomView } from './roomTypes';
import { COLLAB_PROTOCOL_VERSION, collabFail, collabOk, type CollabEntry, type CollabFrame, type CollabHostFrame, type CollabInputKind, type CollabResult } from './types';
import {
  CollabRelayClient,
  type CollabRelayConfig,
  type CollabRelayFrameMeta,
  type RelaySocketFactory,
} from './relayClientCore';
import { assembleSnapshotChunks, entriesDigest } from './snapshotCore';
import { guestChannel } from './collabSyncCore';
import { enqueueGuestFrame } from './roomCore';
import { CollabFrameQueue, estimateJsonBytes, type CollabQueueLimits } from './queueCore';
import type { CollabGuestRecord } from './roomTypes';
import { normalizeDisplayName } from './cryptoCore';
import type { CollabProtocolCapability, CollabProtocolVersion } from './protocolVersionCore';
import { isV3OnlyFrameType } from './v3FrameCore';
import {
  RELAY_SNAPSHOT_PROGRESS_TIMEOUT_MS,
  RELAY_WELCOME_TIMEOUT_MS,
  RelayRejoinBudget,
  type RelayRejoinState,
  type RelayRejoinTimers,
} from './relayRejoinCore';

/** 默认计时器（定时器不阻止进程退出） */
const DEFAULT_REJOIN_TIMERS: RelayRejoinTimers = {
  setTimeout: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    return timer;
  },
  clearTimeout: handle => {
    clearTimeout(handle);
  },
};

/** relay guest 预取密钥材料（来自密钥预载缓存） */
export interface RelayGuestKeyMaterial {
  /** 已派生的房间密钥 */
  key: Buffer;
  /** 房间盐 */
  salt?: string;
  /** 房间校验值 */
  verifier?: string;
}

/** relay guest 加入入参 */
export interface RelayGuestJoinInput {
  /** 房间标识 */
  roomId: string;
  /** guest 标识 */
  guestId: string;
  /** 显示名 */
  displayName?: string;
  /** 房间口令 */
  passphrase?: string;
  /** 预取密钥材料（来自密钥预载缓存） */
  keyMaterial?: RelayGuestKeyMaterial;
  /** relay 配置 */
  config: CollabRelayConfig;
  /** socket 工厂（测试注入） */
  socketFactory?: RelaySocketFactory;
  /** 事件总线（与 SSE 共用） */
  events: EventEmitter;
  /** 队列预算 */
  queueLimits?: CollabQueueLimits;
  /** 时间基准 */
  now?: () => number;
  /** 计时器依赖（测试注入） */
  timers?: RelayRejoinTimers;
}

/** relay guest 轮询结果 */
export interface RelayGuestPollResult {
  /** 房间视图 */
  room: CollabRoomView;
  /** guest 记录 */
  guest: CollabGuestRecord;
  /** 待消费帧 */
  frames: CollabHostFrame[];
  /** 是否要求重新同步 */
  resync: boolean;
  /** 下一次确认游标 */
  nextCursor: number;
  /** 自动重加入状态 */
  rejoinState: RelayRejoinState;
  /** 当前窗口已用自动重加入次数 */
  rejoinAttempts: number;
  /** 当前窗口剩余自动重加入次数（耗尽后为 0） */
  rejoinRemaining: number;
}

/** relay guest 会话 */
export class CollabRelayGuestSession {
  /** guest 标识 */
  readonly guestId: string;
  /** 房间标识 */
  readonly roomId: string;
  private readonly events: EventEmitter;
  private readonly now: () => number;
  private readonly client: CollabRelayClient;
  private readonly guest: CollabGuestRecord;
  private readonly chunks = new Map<number, CollabHostFrame & { t: 'snapshot-chunk' }>();
  private expectedChunkCount: number | null = null;
  private expectedDigest: string | null = null;
  private sessionId: string | null = null;
  private hostId: string | null = null;
  private droppedHostFrames = 0;
  private endedReason: string | null = null;
  private readonly rejoinBudget = new RelayRejoinBudget();
  private readonly timers: RelayRejoinTimers;
  private rejoinState: RelayRejoinState = 'active';
  /** 宿主等待输入（从状态帧同步，供房间视图展示） */
  private waitingInput: { inputRequired: boolean; inputKind: CollabInputKind | null } = {
    inputRequired: false,
    inputKind: null,
  };
  private welcomeTimer: ReturnType<typeof setTimeout> | null = null;
  private snapshotProgressTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(input: RelayGuestJoinInput) {
    this.guestId = input.guestId;
    this.roomId = input.roomId;
    this.events = input.events;
    this.now = input.now ?? (() => Date.now());
    this.timers = input.timers ?? DEFAULT_REJOIN_TIMERS;
    this.guest = {
      guestId: input.guestId,
      displayName: normalizeDisplayName(input.displayName),
      readOnly: true,
      joinedAt: this.now(),
      lastSeenAt: this.now(),
      entries: [],
      lastSeq: 0,
      ackSeq: 0,
      snapshotSent: false,
      deliveredCursor: 0,
      entryIds: new Set<string>(),
      queue: new CollabFrameQueue(input.queueLimits),
      resyncRequired: false,
    };
    this.client = new CollabRelayClient(input.config, input.socketFactory);
    this.client.setBinding({
      roomId: input.roomId,
      senderId: input.guestId,
      role: 'guest',
      displayName: this.guest.displayName,
      ...(input.passphrase ? { passphrase: input.passphrase } : {}),
      ...(input.keyMaterial
        ? {
            key: input.keyMaterial.key,
            ...(input.keyMaterial.salt ? { salt: input.keyMaterial.salt } : {}),
            ...(input.keyMaterial.verifier ? { verifier: input.keyMaterial.verifier } : {}),
          }
        : {}),
    });
    this.client.setEvents({
      onOpen: isReconnect => {
        this.handleOpen(isReconnect);
      },
      onFrame: (frame, meta) => this.handleFrame(frame, meta),
    });
    this.client.connect();
  }

  /** 最近心跳时间 */
  get lastSeenAt(): number {
    return this.guest.lastSeenAt;
  }

  /** relay 连接状态 */
  get relayStatus(): string {
    return this.client.status;
  }

  /** 当前协商出的协作协议版本 */
  get protocolVersion(): CollabProtocolVersion {
    return this.client.protocolVersion;
  }

  /** 当前协商出的共同能力 */
  get protocolCapabilities(): readonly CollabProtocolCapability[] {
    return this.client.protocolCapabilities;
  }

  /** 自动重加入是否已耗尽 */
  get rejoinExhausted(): boolean {
    return this.rejoinState === 'exhausted';
  }

  /** 当前窗口已用自动重加入次数 */
  get rejoinAttempts(): number {
    return this.rejoinBudget.used(this.now());
  }

  /** 构造房间公共视图 */
  roomView(): CollabRoomView {
    return {
      roomId: this.roomId,
      hostId: this.hostId ?? '',
      sessionId: this.sessionId ?? '',
      scope: 'session',
      readOnly: true,
      participants: 2,
      entryCount: this.guest.entries.length,
      snapshotDigest: this.expectedDigest ?? entriesDigest(this.guest.entries),
      baseSeq: 1,
      nextSeq: this.guest.lastSeq + 1,
      relayEnabled: true,
      relayStatus: this.client.status,
      inputRequired: this.waitingInput.inputRequired,
      inputKind: this.waitingInput.inputKind,
    };
  }

  /** guest 公共视图（relayGuest 标记远端访客写权限入口） */
  guestView(): {
    guestId: string;
    displayName: string;
    readOnly: boolean;
    entryCount: number;
    lastSeq: number;
    relayGuest: true;
  } {
    return {
      guestId: this.guest.guestId,
      displayName: this.guest.displayName,
      readOnly: true,
      entryCount: this.guest.entries.length,
      lastSeq: this.guest.lastSeq,
      relayGuest: true,
    };
  }

  /** 取待消费帧；forceSnapshot 时向 host 请求重发快照 */
  poll(afterSeq: number, forceSnapshot = false, ackCursor = 0): RelayGuestPollResult {
    this.guest.lastSeenAt = this.now();
    this.markAcked(this.guest.queue.ack(Math.min(ackCursor, this.guest.deliveredCursor)));
    if (forceSnapshot) {
      this.chunks.clear();
      this.expectedChunkCount = null;
      this.clearSnapshotProgressTimeout();
      this.guest.resyncRequired = true;
      this.client.requestResync(afterSeq > 0 ? afterSeq : this.guest.lastSeq);
    }
    const frames = this.guest.queue.poll().map(item => item.frame as CollabHostFrame);
    this.guest.deliveredCursor = this.guest.queue.nextCursor;
    const rejoinAttempts = this.rejoinBudget.used(this.now());
    return {
      room: this.roomView(),
      guest: this.guest,
      frames,
      resync: this.guest.resyncRequired || this.endedReason !== null,
      nextCursor: this.guest.deliveredCursor,
      rejoinState: this.rejoinState,
      rejoinAttempts,
      rejoinRemaining: this.rejoinState === 'exhausted' ? 0 : this.rejoinBudget.remaining(this.now()),
    };
  }

  /** 订阅 guest 推送，返回取消函数 */
  subscribe(sink: (frame: CollabHostFrame) => void): () => void {
    for (const item of this.guest.queue.poll()) {
      sink(item.frame as CollabHostFrame);
    }
    const channel = guestChannel(this.roomId, this.guestId);
    this.events.on(channel, sink);
    return () => {
      this.events.off(channel, sink);
    };
  }

  /** 主动请求重发快照：重置自动重加入预算并恢复连接 */
  requestResync(): void {
    this.resetRejoin();
    this.client.requestResync(this.guest.lastSeq);
  }

  /** 提交写令牌（仅协商为 v3 且启用 writeToken 能力时真正发送） */
  submitWriteToken(token: string): CollabResult<true> {
    return this.client.sendWriteToken(token);
  }

  /** 发送追问（仅协商为 v3 且启用 followUp 能力时真正发送，重复/过期本地拒绝） */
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
    if (this.rejoinState === 'exhausted') {
      return collabFail('session-unavailable', '自动重加入已耗尽，无法发送追问');
    }
    return this.client.sendFollowUp(input);
  }

  /** 确认已消费帧并更新操作序号 */
  ack(cursor: number): void {
    this.markAcked(this.guest.queue.ack(Math.min(cursor, this.guest.deliveredCursor)));
  }

  /** 结束 guest 会话并清理全部计时器 */
  dispose(): void {
    this.clearWelcomeTimeout();
    this.clearSnapshotProgressTimeout();
    this.client.close();
  }

  /** 连接建立：按预算发起一次重加入，传输层重连不额外计数 */
  private handleOpen(isReconnect: boolean): void {
    if (this.rejoinState === 'exhausted') {
      return;
    }
    if (!this.consumeRejoin()) {
      return;
    }
    this.sendHello();
    if (isReconnect) {
      this.client.requestResync(this.guest.lastSeq);
    }
    this.armWelcomeTimeout();
  }

  /** 消费一次自动重加入预算；耗尽时立即停止自动重试 */
  private consumeRejoin(): boolean {
    if (this.rejoinBudget.tryConsume(this.now())) {
      return true;
    }
    this.exhaustRejoin();
    return false;
  }

  /** 重置自动重加入预算并恢复自动重连（用户手动重试） */
  private resetRejoin(): void {
    this.rejoinBudget.reset();
    this.rejoinState = 'active';
    this.client.resumeReconnect();
  }

  /** 预算耗尽：停止自动重试、保留重同步标记并通知订阅者 */
  private exhaustRejoin(): void {
    if (this.rejoinState === 'exhausted') {
      return;
    }
    this.rejoinState = 'exhausted';
    this.clearWelcomeTimeout();
    this.clearSnapshotProgressTimeout();
    this.chunks.clear();
    this.expectedChunkCount = null;
    this.guest.resyncRequired = true;
    this.client.pauseReconnect();
    this.deliver({
      v: COLLAB_PROTOCOL_VERSION,
      sessionId: this.sessionId ?? this.roomId,
      seq: this.guest.lastSeq,
      t: 'error',
      code: 'rejoin-exhausted',
      message: '自动重加入次数已达上限，请手动重新加入',
      resync: true,
    });
  }

  /** 启动 welcome 等待计时器 */
  private armWelcomeTimeout(): void {
    this.clearWelcomeTimeout();
    this.welcomeTimer = this.timers.setTimeout(() => {
      this.welcomeTimer = null;
      this.handleWelcomeTimeout();
    }, RELAY_WELCOME_TIMEOUT_MS);
  }

  /** 清除 welcome 等待计时器 */
  private clearWelcomeTimeout(): void {
    if (this.welcomeTimer === null) {
      return;
    }
    this.timers.clearTimeout(this.welcomeTimer);
    this.welcomeTimer = null;
  }

  /** welcome 超时：在预算内再次发起重加入 */
  private handleWelcomeTimeout(): void {
    if (this.rejoinState === 'exhausted' || this.client.status !== 'connected') {
      return;
    }
    if (!this.consumeRejoin()) {
      return;
    }
    this.sendHello();
    this.armWelcomeTimeout();
  }

  /** 启动快照分块进度计时器 */
  private armSnapshotProgressTimeout(): void {
    this.clearSnapshotProgressTimeout();
    this.snapshotProgressTimer = this.timers.setTimeout(() => {
      this.snapshotProgressTimer = null;
      this.handleSnapshotProgressTimeout();
    }, RELAY_SNAPSHOT_PROGRESS_TIMEOUT_MS);
  }

  /** 清除快照分块进度计时器 */
  private clearSnapshotProgressTimeout(): void {
    if (this.snapshotProgressTimer === null) {
      return;
    }
    this.timers.clearTimeout(this.snapshotProgressTimer);
    this.snapshotProgressTimer = null;
  }

  /** 快照分块进度超时：丢弃半成品并在预算内请求重发 */
  private handleSnapshotProgressTimeout(): void {
    if (this.rejoinState === 'exhausted' || this.client.status !== 'connected') {
      return;
    }
    this.chunks.clear();
    this.expectedChunkCount = null;
    this.guest.resyncRequired = true;
    this.deliver({
      v: COLLAB_PROTOCOL_VERSION,
      sessionId: this.sessionId ?? this.roomId,
      seq: this.guest.lastSeq,
      t: 'error',
      code: 'snapshot-timeout',
      message: '快照分块进度超时，已请求重新同步',
      resync: true,
    });
    if (!this.consumeRejoin()) {
      return;
    }
    this.client.requestResync(this.guest.lastSeq);
    this.armWelcomeTimeout();
  }

  /** 发送 hello 帧（连接建立后触发，用于 host 回发快照） */
  private sendHello(): void {
    this.client.publishFrame({
      v: COLLAB_PROTOCOL_VERSION,
      sessionId: this.sessionId ?? this.roomId,
      seq: this.guest.lastSeq,
      t: 'hello',
      roomId: this.roomId,
      displayName: this.guest.displayName,
    });
  }

  /** 已丢弃的伪造/漂移 host 帧数量（观测用） */
  get hostFrameDropCount(): number {
    return this.droppedHostFrames;
  }

  /** 处理 host 下行帧：固定首个合法 host 身份，后续只接受同一发送者 */
  private handleFrame(frame: CollabFrame, meta: CollabRelayFrameMeta): void {
    if (meta.role !== 'host' || meta.senderId === this.guestId) {
      this.droppedHostFrames += 1;
      return;
    }
    if (this.hostId && this.hostId !== meta.senderId) {
      this.droppedHostFrames += 1;
      return;
    }
    if (!this.isHostFrame(frame)) {
      this.droppedHostFrames += 1;
      return;
    }
    if (!this.hostId) {
      this.hostId = meta.senderId;
    }
    this.guest.lastSeenAt = this.now();
    if (!this.updateReplica(frame)) {
      return;
    }
    this.deliver(frame);
  }

  /** 判断是否为 host 帧 */
  private isHostFrame(frame: CollabFrame): frame is CollabHostFrame {
    return (
      isV3OnlyFrameType(frame.t) ||
      frame.t === 'welcome' ||
      frame.t === 'snapshot-chunk' ||
      frame.t === 'op' ||
      frame.t === 'state' ||
      frame.t === 'bye' ||
      frame.t === 'error'
    );
  }

  /** 更新 guest 视图副本（仅用于元信息展示）；返回是否允许继续投递 */
  private updateReplica(frame: CollabHostFrame): boolean {
    if (frame.t === 'welcome') {
      this.clearWelcomeTimeout();
      this.sessionId = frame.sessionId;
      this.chunks.clear();
      this.expectedChunkCount = null;
      this.expectedDigest = frame.snapshotDigest;
      this.guest.lastSeq = frame.seq;
      if (frame.entryCount > 0) {
        this.armSnapshotProgressTimeout();
      } else {
        this.clearSnapshotProgressTimeout();
      }
      return true;
    }
    if (frame.t === 'snapshot-chunk') {
      return this.acceptChunk(frame);
    }
    if (frame.t === 'op') {
      this.applyOp(frame.op.seq, frame.op.kind, frame.op.entry, frame.op.entryId, frame.op.scope);
      return true;
    }
    if (frame.t === 'state') {
      // info 状态帧携带宿主等待输入，记录供房间视图展示（老宿主缺省按无等待处理）
      const required = frame.inputRequired === true;
      this.waitingInput = {
        inputRequired: required,
        inputKind: required && frame.inputKind ? frame.inputKind : null,
      };
      return true;
    }
    if (frame.t === 'error' && frame.resync) {
      this.clearWelcomeTimeout();
      this.clearSnapshotProgressTimeout();
      this.guest.resyncRequired = true;
      this.chunks.clear();
      this.expectedChunkCount = null;
      return true;
    }
    if (frame.t === 'bye') {
      this.clearWelcomeTimeout();
      this.clearSnapshotProgressTimeout();
      this.endedReason = frame.reason;
    }
    return true;
  }

  /** 收集快照块并在收齐后重建副本 */
  private acceptChunk(frame: CollabHostFrame & { t: 'snapshot-chunk' }): boolean {
    this.clearWelcomeTimeout();
    if (this.expectedChunkCount !== null && this.expectedChunkCount !== frame.chunkCount) {
      this.chunks.clear();
      this.expectedChunkCount = null;
    }
    this.expectedChunkCount = frame.chunkCount;
    this.chunks.set(frame.chunkIndex, frame);
    if (this.chunks.size < frame.chunkCount) {
      this.armSnapshotProgressTimeout();
      return true;
    }
    this.clearSnapshotProgressTimeout();
    const chunks = [...this.chunks.values()].map(chunk => ({
      chunkIndex: chunk.chunkIndex,
      chunkCount: chunk.chunkCount,
      entries: chunk.entries,
      digest: chunk.digest,
      final: chunk.final,
    }));
    const assembled = assembleSnapshotChunks(chunks, this.expectedDigest ?? undefined);
    if (!assembled.ok) {
      this.chunks.clear();
      this.guest.resyncRequired = true;
      this.deliver({
        v: COLLAB_PROTOCOL_VERSION,
        sessionId: this.sessionId ?? this.roomId,
        seq: this.guest.lastSeq,
        t: 'error',
        code: 'digest-mismatch',
        message: '快照摘要校验失败，已丢弃不可信内容',
        resync: true,
      });
      return false;
    }
    this.guest.entries = assembled.value;
    this.guest.entryIds = new Set(
      assembled.value.map((entry, index) => {
        const id = entry.id;
        return typeof id === 'string' && id.length > 0 ? id : `entry-${index + 1}`;
      }),
    );
    this.guest.resyncRequired = false;
    this.chunks.clear();
    return true;
  }

  /** 应用一条增量到 guest 视图 */
  private applyOp(
    seq: number,
    kind: 'entry-append' | 'scope-update',
    entry?: CollabEntry,
    entryId?: string,
    _scope?: unknown,
  ): void {
    if (seq <= this.guest.lastSeq) {
      return;
    }
    if (kind === 'entry-append' && entry) {
      const id = entryId ?? (typeof entry.id === 'string' ? entry.id : `entry-${seq}`);
      const index = this.guest.entries.findIndex((item, position) => {
        const itemId = typeof item.id === 'string' && item.id ? item.id : `entry-${position + 1}`;
        return itemId === id;
      });
      if (index >= 0) {
        this.guest.entries[index] = entry;
      } else {
        this.guest.entries.push(entry);
        this.guest.entryIds.add(id);
      }
    }
    this.guest.lastSeq = seq;
  }

  /** 记录已确认的操作序号 */
  private markAcked(dropped: readonly { frame: CollabFrame }[]): void {
    for (const item of dropped) {
      if (item.frame.t === 'op') {
        this.guest.ackSeq = Math.max(this.guest.ackSeq, item.frame.op.seq);
      }
    }
  }

  /** 投递帧：有订阅者直接推送，否则入队 */
  private deliver(frame: CollabHostFrame): void {
    const channel = guestChannel(this.roomId, this.guestId);
    if (this.events.listenerCount(channel) > 0) {
      this.events.emit(channel, frame);
      return;
    }
    const kind = frame.t === 'op' ? 'op' : frame.t === 'snapshot-chunk' ? 'snapshot' : 'state';
    const result = enqueueGuestFrame(this.guest, frame, kind, estimateJsonBytes(frame));
    if (result.droppedSeqs.length > 0) {
      this.guest.resyncRequired = true;
    }
  }
}

/** relay guest 结果包装 */
export function createRelayGuestSession(input: RelayGuestJoinInput): CollabResult<CollabRelayGuestSession> {
  return collabOk(new CollabRelayGuestSession(input));
}

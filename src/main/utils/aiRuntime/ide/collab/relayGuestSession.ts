/**
 * relay guest 会话：通过 relay 接收 host 发布的快照与增量，复用本地 guest 队列语义。
 * 网络层可注入 socket 工厂，测试不触网。
 */
import type { EventEmitter } from 'node:events';
import type { CollabRoomView } from './roomTypes';
import { COLLAB_PROTOCOL_VERSION, collabOk, type CollabEntry, type CollabFrame, type CollabHostFrame, type CollabResult } from './types';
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

  constructor(input: RelayGuestJoinInput) {
    this.guestId = input.guestId;
    this.roomId = input.roomId;
    this.events = input.events;
    this.now = input.now ?? (() => Date.now());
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
    });
    this.client.setEvents({
      onOpen: isReconnect => {
        this.sendHello();
        if (isReconnect) {
          this.client.requestResync(this.guest.lastSeq);
        }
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
    };
  }

  /** guest 公共视图 */
  guestView(): { guestId: string; displayName: string; readOnly: boolean; entryCount: number; lastSeq: number } {
    return {
      guestId: this.guest.guestId,
      displayName: this.guest.displayName,
      readOnly: true,
      entryCount: this.guest.entries.length,
      lastSeq: this.guest.lastSeq,
    };
  }

  /** 取待消费帧；forceSnapshot 时向 host 请求重发快照 */
  poll(afterSeq: number, forceSnapshot = false, ackCursor = 0): RelayGuestPollResult {
    this.guest.lastSeenAt = this.now();
    this.markAcked(this.guest.queue.ack(Math.min(ackCursor, this.guest.deliveredCursor)));
    if (forceSnapshot) {
      this.chunks.clear();
      this.expectedChunkCount = null;
      this.guest.resyncRequired = true;
      this.client.requestResync(afterSeq > 0 ? afterSeq : this.guest.lastSeq);
    }
    const frames = this.guest.queue.poll().map(item => item.frame as CollabHostFrame);
    this.guest.deliveredCursor = this.guest.queue.nextCursor;
    return {
      room: this.roomView(),
      guest: this.guest,
      frames,
      resync: this.guest.resyncRequired || this.endedReason !== null,
      nextCursor: this.guest.deliveredCursor,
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

  /** 主动请求重发快照 */
  requestResync(): void {
    this.client.requestResync(this.guest.lastSeq);
  }

  /** 确认已消费帧并更新操作序号 */
  ack(cursor: number): void {
    this.markAcked(this.guest.queue.ack(Math.min(cursor, this.guest.deliveredCursor)));
  }

  /** 结束 guest 会话 */
  dispose(): void {
    this.client.close();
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
      this.sessionId = frame.sessionId;
      this.chunks.clear();
      this.expectedChunkCount = null;
      this.expectedDigest = frame.snapshotDigest;
      this.guest.lastSeq = frame.seq;
      return true;
    }
    if (frame.t === 'snapshot-chunk') {
      return this.acceptChunk(frame);
    }
    if (frame.t === 'op') {
      this.applyOp(frame.op.seq, frame.op.kind, frame.op.entry, frame.op.entryId, frame.op.scope);
      return true;
    }
    if (frame.t === 'error' && frame.resync) {
      this.guest.resyncRequired = true;
      this.chunks.clear();
      this.expectedChunkCount = null;
      return true;
    }
    if (frame.t === 'bye') {
      this.endedReason = frame.reason;
    }
    return true;
  }

  /** 收集快照块并在收齐后重建副本 */
  private acceptChunk(frame: CollabHostFrame & { t: 'snapshot-chunk' }): boolean {
    if (this.expectedChunkCount !== null && this.expectedChunkCount !== frame.chunkCount) {
      this.chunks.clear();
      this.expectedChunkCount = null;
    }
    this.expectedChunkCount = frame.chunkCount;
    this.chunks.set(frame.chunkIndex, frame);
    if (this.chunks.size < frame.chunkCount) {
      return true;
    }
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

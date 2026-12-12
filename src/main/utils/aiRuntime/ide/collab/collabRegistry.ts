/**
 * 本地多端协作注册表：在主进程内存中维护房间、guest 连接与会话增量。
 * 同机多窗口通过 nodeServer RPC 与主进程 EventEmitter 交互，不依赖外部服务。
 */
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { enqueueFollowUpAndWaitIdle } from '../chat/ideAsyncJobs';
import { appendOp, needsResync, opsAfter } from './opLogCore';
import { createRoomSecrets } from './cryptoCore';
import { estimateJsonBytes } from './queueCore';
import { CollabConnectionStore, type CollabConnection } from './connectionCore';
import type { CollabGuestRecord } from './roomTypes';
import {
  createRoomRecord,
  enqueueGuestFrame,
  guestView,
  joinRoomRecord,
  leaveRoomRecord,
  resetGuestReplica,
  roomView,
  stopShareRecord,
  sweepRoomRecord,
  switchRoomRecord,
  touchGuest,
  updateScopeRecord,
  type CollabRoomRecord,
} from './roomCore';
import { entryKey } from './replicaCore';
import { entriesDigest } from './snapshotCore';
import { shrinkEntryForReplication } from './replicationShrinkCore';
import { createIdeSessionSource, type CollabSessionSource } from './sessionSource';
import { defaultCollabSettings, type CollabSettings } from './settingsCore';
import { CollabRelayClient, normalizeRelayConfig, type RelaySocketFactory } from './relayClientCore';
import { handleRelayGuestFrame, publishRelaySnapshot } from './relayHostCore';
import { CollabRelayHostV3Core } from './relayHostV3Core';
import { CollabRelayGuestSession } from './relayGuestSession';
import {
  GuestKeyPreloadService,
  guestKeyPreloadFailed,
  guestKeyPreloadReady,
  type GuestKeyPreloadResult,
} from './guestKeyPreloadCore';
import { createRelayGuestKeyProbe } from './relayGuestKeyProbe';
import type { RelayRejoinState } from './relayRejoinCore';
import { buildByeFrame, buildOpFrame, buildScopeOp } from './frameBuilders';
import {
  buildInitialFrames,
  createHostPseudoGuest,
  deliverFrame,
  guestChannel,
  guestEndedChannel,
  syncRoom,
  type CollabSyncContext,
} from './collabSyncCore';
import type {
  CollabEntry,
  CollabFollowUpFrame,
  CollabFrame,
  CollabHostFrame,
  CollabResult,
  CollabShareScope,
} from './types';
import { collabFail, collabOk } from './types';

/** 会话同步防抖毫秒数 */
const SYNC_DEBOUNCE_MS = 60;

/** 创建房间入参 */
export interface CollabCreateInput {
  /** host 标识 */
  hostId?: string;
  /** 会话标识 */
  sessionId: string;
  /** 房间口令 */
  passphrase?: string;
  /** 是否只读 */
  readOnly?: boolean;
  /** 共享范围 */
  scope?: CollabShareScope;
  /** relay 地址覆盖 */
  relayUrl?: string;
  /** relay 令牌覆盖 */
  relayToken?: string;
  /** 期望写令牌（仅内存持有，用于校验 guest write-token） */
  writeToken?: string;
}

/** 创建结果 */
export interface CollabCreateResult {
  /** 房间视图 */
  room: ReturnType<typeof roomView>;
  /** host 标识 */
  hostId: string;
  /** 服务端签发的连接令牌 */
  connectionToken: string;
  /** 初始帧（welcome + 快照 + state） */
  frames: CollabHostFrame[];
}

/** 加入结果 */
export interface CollabJoinResult {
  /** 房间视图 */
  room: ReturnType<typeof roomView>;
  /** guest 视图 */
  guest: ReturnType<typeof guestView>;
  /** 服务端签发的连接令牌 */
  connectionToken: string;
  /** 初始帧 */
  frames: CollabHostFrame[];
}

/** 状态结果 */
export interface CollabStatusResult {
  /** 房间视图 */
  room: ReturnType<typeof roomView>;
  /** 当前角色 */
  role: 'host' | 'guest';
  /** guest 视图（guest 角色时存在） */
  guest?: ReturnType<typeof guestView>;
  /** host 视角的 guest 列表 */
  guests?: ReturnType<typeof guestView>[];
  /** 待消费帧 */
  frames: CollabHostFrame[];
  /** 是否要求重新同步 */
  resync: boolean;
  /** 下一次确认游标 */
  nextCursor: number;
  /** 自动重加入状态（relay guest） */
  rejoinState?: RelayRejoinState;
  /** 当前窗口已用自动重加入次数（relay guest） */
  rejoinAttempts?: number;
  /** 当前窗口剩余自动重加入次数（relay guest） */
  rejoinRemaining?: number;
}

/** relay guest 加入入参 */
export interface CollabRelayJoinInput {
  /** 房间标识 */
  roomId: string;
  /** guest 标识 */
  guestId: string;
  /** 显示名 */
  displayName?: string;
  /** 房间口令 */
  passphrase?: string;
  /** relay 地址 */
  relayUrl?: string;
  /** relay 令牌 */
  relayToken?: string;
}

/** 事件订阅者 */
export type CollabFrameSink = (frame: CollabHostFrame) => void;

/** host 追问投递入参 */
export interface CollabHostFollowUpDelivery {
  /** 房间记录 */
  room: CollabRoomRecord;
  /** 已通过校验的追问帧 */
  frame: CollabFollowUpFrame;
  /** 发送追问的 guest 标识 */
  guestId: string;
}

/** host 追问投递回调（返回 false 表示投递失败，调用方回滚去重） */
export type CollabHostFollowUpSink = (delivery: CollabHostFollowUpDelivery) => boolean;

/** 本地协作注册表 */
export class CollabRegistry {
  private readonly rooms = new Map<string, CollabRoomRecord>();
  private readonly hostRooms = new Map<string, string>();
  private readonly guestRooms = new Map<string, string>();
  private readonly connections = new CollabConnectionStore();
  private readonly relayGuests = new Map<string, CollabRelayGuestSession>();
  private readonly guestKeyPreload: GuestKeyPreloadService;
  private readonly subscriptions = new Map<string, () => void>();
  private readonly syncTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly events = new EventEmitter();
  private readonly source: CollabSessionSource;
  private readonly settings: CollabSettings;
  private readonly relayFactory: ((config: { url: string; token?: string }) => CollabRelayClient) | undefined;
  private readonly relaySocketFactory: RelaySocketFactory | undefined;
  private readonly hostFollowUpSink: CollabHostFollowUpSink | undefined;
  private readonly now: () => number;
  private readonly syncContext: CollabSyncContext;

  constructor(options?: {
    source?: CollabSessionSource;
    settings?: CollabSettings;
    relayFactory?: (config: { url: string; token?: string }) => CollabRelayClient;
    relaySocketFactory?: RelaySocketFactory;
    hostFollowUpSink?: CollabHostFollowUpSink;
    now?: () => number;
  }) {
    this.source = options?.source ?? createIdeSessionSource();
    this.settings = options?.settings ?? defaultCollabSettings();
    this.relayFactory = options?.relayFactory;
    this.relaySocketFactory = options?.relaySocketFactory;
    this.hostFollowUpSink = options?.hostFollowUpSink;
    this.now = options?.now ?? (() => Date.now());
    this.guestKeyPreload = new GuestKeyPreloadService({
      probeFactory: input =>
        createRelayGuestKeyProbe(
          input,
          this.relaySocketFactory ? { socketFactory: this.relaySocketFactory } : undefined,
        ),
      now: this.now,
    });
    this.events.setMaxListeners(0);
    this.syncContext = {
      source: this.source,
      settings: this.settings,
      events: this.events,
      onHostFrame: (room, frame) => {
        room.relay?.sendFrame(frame, room.secrets?.key);
      },
    };
  }

  /** 创建房间并返回快照帧 */
  createRoom(input: CollabCreateInput): CollabResult<CollabCreateResult> {
    const raw = this.source.readEntries(input.sessionId);
    if (!raw) {
      return collabFail('session-unavailable', '当前会话尚未加载到主进程');
    }
    const hostId = input.hostId ?? this.randomId();
    const secrets = createRoomSecrets(input.passphrase);
    const record = createRoomRecord({
      hostId,
      sessionId: input.sessionId,
      readOnly: input.readOnly ?? true,
      ...(input.scope ? { scope: input.scope } : {}),
      ...(secrets ? { secrets } : {}),
      ...(input.writeToken ? { writeToken: input.writeToken } : {}),
      now: this.now(),
    });
    this.fillSnapshot(record, raw);
    this.attachRelay(record, input);
    this.registerRoom(record);
    this.seedSessionState(record);
    const guest = createHostPseudoGuest(record);
    const frames = buildInitialFrames(record, guest);
    this.mirrorFrames(record, frames);
    const connectionToken = this.connections.issue(record.roomId, 'host', hostId);
    return collabOk({ room: roomView(record), hostId, connectionToken, frames });
  }

  /** guest 加入房间 */
  joinRoom(input: {
    roomId: string;
    guestId?: string;
    displayName?: string;
    passphrase?: string;
  }): CollabResult<CollabJoinResult> {
    const room = this.rooms.get(input.roomId);
    if (!room) {
      return collabFail('not-found', '房间不存在或已结束');
    }
    const joined = joinRoomRecord(room, {
      ...(input.guestId ? { guestId: input.guestId } : {}),
      ...(input.displayName ? { displayName: input.displayName } : {}),
      ...(input.passphrase ? { passphrase: input.passphrase } : {}),
      queueLimits: { maxFrames: this.settings.maxQueueFrames, maxBytes: this.settings.maxQueueBytes },
      now: this.now(),
    });
    if (!joined.ok) {
      return joined;
    }
    const guest = joined.value;
    resetGuestReplica(guest, room.entries, room.log.nextSeq - 1);
    this.guestRooms.set(guest.guestId, room.roomId);
    this.seedSessionState(room);
    const frames = buildInitialFrames(room, guest);
    this.mirrorFrames(room, frames);
    const connectionToken = this.connections.issue(room.roomId, 'guest', guest.guestId);
    return collabOk({ room: roomView(room), guest: guestView(guest), connectionToken, frames });
  }

  /** guest 直接经 relay 加入远程房间 */
  joinRelayRoom(input: CollabRelayJoinInput): CollabResult<CollabJoinResult> {
    const parsed = normalizeRelayConfig({ url: input.relayUrl, token: input.relayToken });
    if (!parsed.ok) {
      return parsed;
    }
    if (!parsed.value) {
      return collabFail('relay-invalid', '请填写 relay 地址');
    }
    if (!input.guestId) {
      return collabFail('invalid-field', 'guestId 不能为空');
    }
    this.connections.revokePrincipal(input.roomId, input.guestId);
    this.relayGuests.get(input.guestId)?.dispose();
    const joinPassphrase = input.passphrase;
    const keyMaterial = joinPassphrase?.trim()
      ? this.guestKeyPreload.take({
          roomId: input.roomId,
          relayUrl: parsed.value.url,
          ...(parsed.value.token ? { relayToken: parsed.value.token } : {}),
          passphrase: joinPassphrase,
        })
      : null;
    try {
      const session = new CollabRelayGuestSession({
        roomId: input.roomId,
        guestId: input.guestId,
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.passphrase ? { passphrase: input.passphrase } : {}),
        ...(keyMaterial ? { keyMaterial } : {}),
        config: parsed.value,
        ...(this.relaySocketFactory ? { socketFactory: this.relaySocketFactory } : {}),
        events: this.events,
        queueLimits: { maxFrames: this.settings.maxQueueFrames, maxBytes: this.settings.maxQueueBytes },
        now: this.now,
      });
      this.relayGuests.set(input.guestId, session);
      const connectionToken = this.connections.issue(input.roomId, 'guest', input.guestId);
      return collabOk({ room: session.roomView(), guest: session.guestView(), connectionToken, frames: [] });
    } catch {
      return collabFail('relay-invalid', 'relay 连接初始化失败');
    }
  }

  /** 远端 guest 提交写令牌：只在 relay 会话内校验，令牌不落盘不打日志 */
  submitWriteToken(roomId: string, guestId: string, token: string): CollabResult<true> {
    const relayGuest = this.relayGuests.get(guestId);
    if (!relayGuest || relayGuest.roomId !== roomId) {
      return collabFail('forbidden', '写权限仅对已加入的远端访客可用');
    }
    return relayGuest.submitWriteToken(token);
  }

  /** 离开房间；host 离开会结束整房 */
  leave(roomId: string, actorId: string): CollabResult<{ ended: boolean }> {
    const relayGuest = this.relayGuests.get(actorId);
    if (relayGuest && relayGuest.roomId === roomId) {
      relayGuest.dispose();
      this.relayGuests.delete(actorId);
      this.connections.revokePrincipal(roomId, actorId);
      return collabOk({ ended: false });
    }
    const room = this.rooms.get(roomId);
    if (!room) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const role: 'host' | 'guest' | undefined =
      actorId === room.hostId ? 'host' : room.guests.has(actorId) ? 'guest' : undefined;
    if (!role) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const result = leaveRoomRecord(room, actorId);
    if (role === 'guest') {
      this.guestRooms.delete(actorId);
      this.connections.revokePrincipal(roomId, actorId);
    }
    if (result.ended) {
      this.endRoom(room.roomId, 'host-left');
    }
    return collabOk({ ended: result.ended });
  }

  /** 停止共享：guest 调用会被权限层拒绝 */
  stopShare(roomId: string, actorId: string): CollabResult<{ ended: true }> {
    const room = this.rooms.get(roomId);
    if (!room) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const check = stopShareRecord(room, actorId);
    if (!check.ok) {
      return check;
    }
    this.endRoom(room.roomId, 'host-stopped');
    return collabOk({ ended: true });
  }

  /** 修改共享范围（仅 host），并向同房间成员广播范围变更事件 */
  updateScope(roomId: string, actorId: string, scope: CollabShareScope): CollabResult<true> {
    const room = this.rooms.get(roomId);
    if (!room) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const check = updateScopeRecord(room, actorId, scope);
    if (!check.ok) {
      return check;
    }
    const op = buildScopeOp(room.log.nextSeq, scope);
    const appended = appendOp(room.log, op);
    if (!appended.accepted) {
      return collabFail('invalid-field', '共享范围更新失败');
    }
    if (appended.droppedSeqs.length > 0) {
      for (const guest of room.guests.values()) {
        guest.resyncRequired = true;
      }
    }
    const frame = buildOpFrame(room, op);
    for (const guest of room.guests.values()) {
      if (deliverFrame(this.syncContext, room, guest, frame, 'op')) {
        guest.lastSeq = Math.max(guest.lastSeq, op.seq);
      }
    }
    return collabOk(true);
  }

  /** host 换房（清理旧 guest 与旧订阅） */
  switchRoom(
    roomId: string,
    actorId: string,
    input: { sessionId: string },
  ): CollabResult<CollabCreateResult> {
    const room = this.rooms.get(roomId);
    if (!room) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const raw = this.source.readEntries(input.sessionId);
    if (!raw) {
      return collabFail('session-unavailable', '目标会话尚未加载到主进程');
    }
    const switched = switchRoomRecord(room, actorId, { sessionId: input.sessionId, now: this.now() });
    if (!switched.ok) {
      return switched;
    }
    const next = switched.value;
    const relayConfig = room.relayConfig ?? {
      url: this.settings.relayUrl,
      ...(this.settings.relayToken ? { token: this.settings.relayToken } : {}),
    };
    this.endRoom(room.roomId, 'host-switched');
    this.fillSnapshot(next, raw);
    // info 换房沿用原 relay 配置重建连接，远端 guest 可重新加入新房间
    this.attachRelay(next, {
      sessionId: input.sessionId,
      ...(relayConfig.url ? { relayUrl: relayConfig.url } : {}),
      ...(relayConfig.token ? { relayToken: relayConfig.token } : {}),
    });
    this.registerRoom(next);
    this.seedSessionState(next);
    const guest = createHostPseudoGuest(next);
    const frames = buildInitialFrames(next, guest);
    this.mirrorFrames(next, frames);
    const connectionToken = this.connections.issue(next.roomId, 'host', next.hostId);
    return collabOk({ room: roomView(next), hostId: next.hostId, connectionToken, frames });
  }

  /** 查询当前角色状态并取出未确认帧 */
  status(roomId: string, actorId: string): CollabResult<CollabStatusResult> {
    const relayGuest = this.relayGuests.get(actorId);
    if (relayGuest && relayGuest.roomId === roomId) {
      const polled = relayGuest.poll(0);
      return collabOk({
        room: polled.room,
        role: 'guest',
        guest: relayGuest.guestView(),
        frames: polled.frames,
        resync: polled.resync,
        nextCursor: polled.nextCursor,
        rejoinState: polled.rejoinState,
        rejoinAttempts: polled.rejoinAttempts,
        rejoinRemaining: polled.rejoinRemaining,
      });
    }
    const room = this.rooms.get(roomId);
    if (!room) {
      return collabFail('not-found', '当前不在任何房间');
    }
    if (actorId === room.hostId) {
      room.lastHostSeenAt = this.now();
      return collabOk({
        room: roomView(room),
        role: 'host',
        guests: this.listGuests(room),
        frames: [],
        resync: false,
        nextCursor: 0,
      });
    }
    const guest = room.guests.get(actorId);
    if (!guest) {
      return collabFail('not-found', 'guest 已不在房间');
    }
    touchGuest(room, guest.guestId, this.now());
    guest.deliveredCursor = guest.queue.nextCursor;
    return collabOk({
      room: roomView(room),
      role: 'guest',
      guest: guestView(guest),
      frames: guest.queue.poll().map(item => item.frame as CollabHostFrame),
      resync: guest.resyncRequired,
      nextCursor: guest.deliveredCursor,
    });
  }

  /** guest 按序号拉取增量；未确认帧在 ack 前保留，重复 poll 幂等 */
  pollGuest(
    roomId: string,
    guestId: string,
    afterSeq: number,
    options?: { forceSnapshot?: boolean; ackCursor?: number },
  ): CollabResult<CollabStatusResult> {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest && relayGuest.roomId === roomId) {
      const polled = relayGuest.poll(afterSeq, options?.forceSnapshot, options?.ackCursor ?? 0);
      return collabOk({
        room: polled.room,
        role: 'guest',
        guest: relayGuest.guestView(),
        frames: polled.frames,
        resync: polled.resync,
        nextCursor: polled.nextCursor,
        rejoinState: polled.rejoinState,
        rejoinAttempts: polled.rejoinAttempts,
        rejoinRemaining: polled.rejoinRemaining,
      });
    }
    const room = this.rooms.get(roomId);
    const guest = room?.guests.get(guestId);
    if (!room || !guest) {
      return collabFail('not-found', 'guest 已不在房间');
    }
    touchGuest(room, guestId, this.now());
    const ackCursor = Math.min(options?.ackCursor ?? 0, guest.deliveredCursor);
    this.markAckedOps(guest, guest.queue.ack(ackCursor));
    const effectiveAfter = Math.max(afterSeq, guest.ackSeq);
    if (options?.forceSnapshot || !guest.snapshotSent || guest.resyncRequired || needsResync(room.log, effectiveAfter)) {
      guest.queue.clear();
      resetGuestReplica(guest, room.entries, room.log.nextSeq - 1);
      this.seedSessionState(room);
      this.enqueueFrames(guest, buildInitialFrames(room, guest));
      guest.snapshotSent = true;
      guest.deliveredCursor = guest.queue.nextCursor;
      return collabOk({
        room: roomView(room),
        role: 'guest',
        guest: guestView(guest),
        frames: guest.queue.poll().map(item => item.frame as CollabHostFrame),
        resync: true,
        nextCursor: guest.deliveredCursor,
      });
    }
    const queued = guest.queue.poll();
    const seenOps = new Set<number>();
    for (const item of queued) {
      if (item.frame.t === 'op') {
        seenOps.add(item.frame.op.seq);
      }
    }
    for (const op of opsAfter(room.log, effectiveAfter)) {
      if (seenOps.has(op.seq)) {
        continue;
      }
      const frame = buildOpFrame(room, op);
      guest.queue.push({ frame, bytes: estimateJsonBytes(frame), kind: 'op' });
      guest.lastSeq = Math.max(guest.lastSeq, op.seq);
    }
    guest.deliveredCursor = guest.queue.nextCursor;
    return collabOk({
      room: roomView(room),
      role: 'guest',
      guest: guestView(guest),
      frames: guest.queue.poll().map(item => item.frame as CollabHostFrame),
      resync: false,
      nextCursor: guest.deliveredCursor,
    });
  }

  /** 订阅 guest 推送帧（SSE/长连接使用），返回取消函数 */
  subscribeGuest(roomId: string, guestId: string, sink: CollabFrameSink): () => void {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest && relayGuest.roomId === roomId) {
      return relayGuest.subscribe(sink);
    }
    const room = this.rooms.get(roomId);
    const guest = room?.guests.get(guestId);
    if (!guest) {
      return () => undefined;
    }
    for (const item of guest.queue.poll()) {
      sink(item.frame as CollabHostFrame);
    }
    const channel = guestChannel(roomId, guestId);
    this.events.on(channel, sink);
    return () => {
      this.events.off(channel, sink);
    };
  }

  /** 强制 guest 重新同步：本地返回快照帧，relay 向 host 请求快照 */
  resyncGuest(roomId: string, guestId: string): CollabResult<CollabStatusResult> {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest && relayGuest.roomId === roomId) {
      relayGuest.requestResync();
      const polled = relayGuest.poll(0);
      return collabOk({
        room: relayGuest.roomView(),
        role: 'guest',
        guest: relayGuest.guestView(),
        frames: [],
        resync: true,
        nextCursor: polled.nextCursor,
        rejoinState: polled.rejoinState,
        rejoinAttempts: polled.rejoinAttempts,
        rejoinRemaining: polled.rejoinRemaining,
      });
    }
    return this.pollGuest(roomId, guestId, 0, { forceSnapshot: true });
  }

  /** 解析并校验服务端连接令牌 */
  resolveConnection(token: string): CollabResult<CollabConnection> {
    const connection = this.connections.resolve(token);
    if (!connection || !this.isConnectionActive(connection)) {
      this.connections.revoke(token);
      return collabFail('forbidden', '连接令牌无效或已过期');
    }
    return collabOk(connection);
  }

  /** 吊销单个连接令牌 */
  revokeConnection(token: string): void {
    this.connections.revoke(token);
  }

  /** 确认 guest 已消费的帧（SSE 写入成功后调用） */
  ackGuest(roomId: string, guestId: string, cursor: number): void {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest && relayGuest.roomId === roomId) {
      relayGuest.ack(cursor);
      return;
    }
    const room = this.rooms.get(roomId);
    const guest = room?.guests.get(guestId);
    if (!guest) {
      return;
    }
    this.markAckedOps(guest, guest.queue.ack(Math.min(cursor, guest.deliveredCursor)));
  }

  /** 判断房间内是否存在该参与者 */
  hasRoomMember(roomId: string, principalId: string): boolean {
    const room = this.rooms.get(roomId);
    if (room) {
      return room.hostId === principalId || room.guests.has(principalId);
    }
    return this.relayGuests.get(principalId)?.roomId === roomId;
  }

  /** 清理超时 guest 与离线 host */
  sweep(): { removedGuests: string[]; endedRooms: string[] } {
    const removedGuests: string[] = [];
    const endedRooms: string[] = [];
    for (const room of [...this.rooms.values()]) {
      const result = sweepRoomRecord(
        room,
        this.now(),
        this.settings.guestTimeoutMs,
        this.settings.hostOfflineTimeoutMs,
      );
      for (const guestId of result.removedGuests) {
        this.guestRooms.delete(guestId);
        this.connections.revokePrincipal(room.roomId, guestId);
        removedGuests.push(guestId);
      }
      if (result.hostOffline) {
        endedRooms.push(room.roomId);
        this.endRoom(room.roomId, 'host-offline');
      }
    }
    for (const [guestId, session] of [...this.relayGuests]) {
      if (this.now() - session.lastSeenAt > this.settings.guestTimeoutMs) {
        session.dispose();
        this.relayGuests.delete(guestId);
        this.connections.revokePrincipal(session.roomId, guestId);
        removedGuests.push(guestId);
      }
    }
    return { removedGuests, endedRooms };
  }

  /** 结束全部房间（测试/进程退出） */
  dispose(): void {
    for (const session of this.relayGuests.values()) {
      session.dispose();
    }
    this.relayGuests.clear();
    for (const roomId of [...this.rooms.keys()]) {
      this.endRoom(roomId, 'disposed');
    }
    this.connections.clear();
    this.guestKeyPreload.dispose();
  }

  /** 进房前预取 relay guest 房间密钥（仅返回状态，不返回密钥明文） */
  preloadGuestKey(input: {
    /** 房间标识 */
    roomId: string;
    /** relay 地址 */
    relayUrl?: string;
    /** relay 令牌 */
    relayToken?: string;
    /** 房间口令 */
    passphrase?: string;
  }): Promise<GuestKeyPreloadResult> {
    const parsed = normalizeRelayConfig({ url: input.relayUrl, token: input.relayToken });
    if (!parsed.ok) {
      return Promise.resolve(guestKeyPreloadFailed('relay-invalid', parsed.message));
    }
    const passphrase = input.passphrase;
    if (!parsed.value || !passphrase?.trim()) {
      return Promise.resolve(guestKeyPreloadReady(false));
    }
    return this.guestKeyPreload.preload({
      roomId: input.roomId,
      relayUrl: parsed.value.url,
      ...(parsed.value.token ? { relayToken: parsed.value.token } : {}),
      passphrase,
    });
  }

  /** 取消进行中的 relay guest 密钥预取 */
  cancelGuestKeyPreload(input: {
    /** 房间标识 */
    roomId: string;
    /** relay 地址 */
    relayUrl?: string;
    /** relay 令牌 */
    relayToken?: string;
    /** 房间口令 */
    passphrase?: string;
  }): boolean {
    const parsed = normalizeRelayConfig({ url: input.relayUrl, token: input.relayToken });
    const passphrase = input.passphrase;
    if (!parsed.ok || !parsed.value || !passphrase?.trim()) {
      return false;
    }
    return this.guestKeyPreload.cancel({
      roomId: input.roomId,
      relayUrl: parsed.value.url,
      ...(parsed.value.token ? { relayToken: parsed.value.token } : {}),
      passphrase,
    });
  }

  /** 判断服务端连接是否仍对应存活的房间成员 */
  private isConnectionActive(connection: CollabConnection): boolean {
    const room = this.rooms.get(connection.roomId);
    if (room) {
      return connection.role === 'host'
        ? room.hostId === connection.principalId
        : room.guests.has(connection.principalId);
    }
    return this.relayGuests.get(connection.principalId)?.roomId === connection.roomId;
  }

  /** 把初始帧写入 guest 待确认队列 */
  private enqueueFrames(guest: CollabGuestRecord, frames: readonly CollabHostFrame[]): void {
    for (const frame of frames) {
      const kind = frame.t === 'op' ? 'op' : frame.t === 'snapshot-chunk' ? 'snapshot' : 'state';
      const result = enqueueGuestFrame(guest, frame, kind, estimateJsonBytes(frame));
      if (result.droppedSeqs.length > 0) {
        guest.resyncRequired = true;
      }
    }
  }

  /** 更新 guest 已确认的操作序号 */
  private markAckedOps(guest: CollabGuestRecord, dropped: readonly { frame: CollabFrame }[]): void {
    for (const item of dropped) {
      if (item.frame.t === 'op') {
        guest.ackSeq = Math.max(guest.ackSeq, item.frame.op.seq);
      }
    }
  }

  /** 注册房间并订阅会话变化 */
  private registerRoom(record: CollabRoomRecord): void {
    record.log.limits.maxOps = this.settings.maxOpLogOps;
    record.log.limits.maxBytes = this.settings.maxOpLogBytes;
    this.rooms.set(record.roomId, record);
    this.hostRooms.set(record.hostId, record.roomId);
    const unsubscribe = this.source.subscribe(record.sessionId, () => this.scheduleSync(record.roomId));
    this.subscriptions.set(record.roomId, unsubscribe);
  }

  /** 用原始条目填充 host 快照 */
  private fillSnapshot(record: CollabRoomRecord, raw: readonly CollabEntry[]): void {
    record.entries = raw.map((entry) => shrinkEntryForReplication(entry, this.settings.maxReplicatedBytes));
    record.entryIds = new Set(record.entries.map((entry, index) => entryKey(entry, index)));
    record.snapshotDigest = entriesDigest(record.entries);
  }

  /** 可选 relay：非法配置静默忽略，绝不阻塞本地房间 */
  private attachRelay(record: CollabRoomRecord, input: CollabCreateInput): void {
    const parsed = normalizeRelayConfig({
      url: input.relayUrl ?? this.settings.relayUrl,
      token: input.relayToken ?? this.settings.relayToken,
    });
    if (!parsed.ok || !parsed.value) {
      return;
    }
    try {
      const client = this.relayFactory ? this.relayFactory(parsed.value) : new CollabRelayClient(parsed.value);
      const hostV3 = new CollabRelayHostV3Core({ now: this.now });
      client.setBinding({
        roomId: record.roomId,
        senderId: record.hostId,
        role: 'host',
        ...(record.secrets ? { key: record.secrets.key, salt: record.secrets.salt, verifier: record.secrets.verifier } : {}),
        ...(record.writeToken ? { writeToken: record.writeToken } : {}),
      });
      client.setEvents({
        onFrame: (frame, meta) => {
          const result = handleRelayGuestFrame({
            room: record,
            frame,
            meta,
            publish: (next, targetId) => client.publishFrame(next, { targetId }),
            negotiated: client.peerProtocol(meta.senderId) ?? null,
            ...(record.writeToken ? { writeToken: record.writeToken } : {}),
            v3: hostV3,
            isKnownGuest: guestId => this.isRelayGuestMember(record, guestId),
          });
          if (result.rejected && frame.t === 'follow-up') {
            // info 宿主业务拒绝后回滚传输层去重登记，允许 guest 补齐写权限后重试
            client.forgetInboundFollowUp(frame.followUpId);
          }
          if (result.followUp) {
            this.deliverHostFollowUp({
              record,
              frame: result.followUp,
              guestId: meta.senderId,
              hostV3,
              client,
            });
          }
        },
        onPeer: peer => {
          if (peer.role === 'guest') {
            const negotiated = client.peerProtocol(peer.peerId);
            publishRelaySnapshot({
              room: record,
              guestId: peer.peerId,
              displayName: peer.displayName,
              publish: (next, targetId) => client.publishFrame(next, { targetId }),
              ...(negotiated ? { protocolVersion: negotiated.version } : {}),
            });
          }
        },
        onPeerLeft: peerId => {
          hostV3.resetGuest(peerId);
        },
      });
      record.relay = client;
      record.relayConfig = parsed.value;
      record.relay.connect();
    } catch {
      record.relay = undefined;
    }
  }

  /** 判断 relay 发送者是否仍是本房间 guest */
  private isRelayGuestMember(record: CollabRoomRecord, guestId: string): boolean {
    if (record.guests.has(guestId)) {
      return true;
    }
    return record.relay?.peerViews().some(peer => peer.peerId === guestId && peer.role === 'guest') ?? false;
  }

  /** 把已通过校验的追问投递到宿主会话后续轮队列 */
  private deliverHostFollowUp(input: {
    /** 房间记录 */
    record: CollabRoomRecord;
    /** 已通过校验的追问帧 */
    frame: CollabFollowUpFrame;
    /** 发送追问的 guest 标识 */
    guestId: string;
    /** host 侧 v3 状态机 */
    hostV3: CollabRelayHostV3Core;
    /** relay 客户端（失败时回滚去重） */
    client: CollabRelayClient;
  }): void {
    const { record, frame, guestId, hostV3, client } = input;
    if (this.hostFollowUpSink) {
      const delivered = this.hostFollowUpSink({ room: record, frame, guestId });
      if (!delivered) {
        this.rollbackHostFollowUp({ frame, guestId, hostV3, client });
      }
      return;
    }
    // info 投递到既有后续轮队列（steer 语义：等线程空闲后作为用户消息追加）
    void enqueueFollowUpAndWaitIdle({ kind: 'steer', threadId: record.sessionId, text: frame.text }).catch(() => {
      this.rollbackHostFollowUp({ frame, guestId, hostV3, client });
    });
  }

  /** 投递失败时回滚去重登记，避免同一追问永久无法重试 */
  private rollbackHostFollowUp(input: {
    /** 追问帧 */
    frame: CollabFollowUpFrame;
    /** guest 标识 */
    guestId: string;
    /** host 侧 v3 状态机 */
    hostV3: CollabRelayHostV3Core;
    /** relay 客户端 */
    client: CollabRelayClient;
  }): void {
    input.hostV3.releaseFollowUp(input.guestId, input.frame.followUpId);
    input.client.forgetInboundFollowUp(input.frame.followUpId);
  }

  /** 把初始帧镜像到可选 relay（未配置时无副作用） */
  private mirrorFrames(room: CollabRoomRecord, frames: CollabHostFrame[]): void {
    if (!room.relay) {
      return;
    }
    for (const frame of frames) {
      room.relay.publishFrame(frame);
    }
  }

  /** 合并本地 guest 与 relay 对端为公共视图 */
  private listGuests(room: CollabRoomRecord): ReturnType<typeof guestView>[] {
    const guests = [...room.guests.values()].map(guest => guestView(guest));
    const relayPeers = room.relay?.peerViews() ?? [];
    for (const peer of relayPeers) {
      if (peer.role !== 'guest' || room.guests.has(peer.peerId)) {
        continue;
      }
      guests.push({
        guestId: peer.peerId,
        displayName: peer.displayName,
        readOnly: true,
        entryCount: 0,
        lastSeq: 0,
      });
    }
    return guests;
  }

  /** 记录房间结束并通知所有 guest */
  private endRoom(roomId: string, reason: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      return;
    }
    const timer = this.syncTimers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      this.syncTimers.delete(roomId);
    }
    this.subscriptions.get(roomId)?.();
    this.subscriptions.delete(roomId);
    const bye = buildByeFrame(room, reason);
    for (const guest of room.guests.values()) {
      deliverFrame(this.syncContext, room, guest, bye, 'state');
      this.events.emit(guestEndedChannel(room.roomId, guest.guestId), reason);
    }
    for (const guestId of room.guests.keys()) {
      this.guestRooms.delete(guestId);
    }
    this.hostRooms.delete(room.hostId);
    room.relay?.publishFrame(bye);
    room.relay?.close();
    this.connections.revokeRoom(roomId);
    this.rooms.delete(roomId);
  }

  /** 防抖调度会话同步 */
  /** 在生成初始帧前写入宿主活动态快照（老数据源缺省时保持空） */
  private seedSessionState(room: CollabRoomRecord): void {
    const readState = this.source.readState;
    if (!readState) {
      return;
    }
    const state = readState(room.sessionId);
    if (!state) {
      return;
    }
    room.sessionState = state;
    room.sessionStateJson = JSON.stringify(state);
  }

  private scheduleSync(roomId: string): void {
    if (this.syncTimers.has(roomId)) {
      return;
    }
    const timer = setTimeout(() => {
      this.syncTimers.delete(roomId);
      const room = this.rooms.get(roomId);
      if (room) {
        syncRoom(this.syncContext, room);
      }
    }, SYNC_DEBOUNCE_MS);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.syncTimers.set(roomId, timer);
  }

  /** 生成随机标识 */
  private randomId(): string {
    return randomBytes(9).toString('base64url');
  }
}

/** 进程级单例（RPC 与 SSE 共用） */
let singleton: CollabRegistry | null = null;

/** 获取协作注册表单例 */
export function getCollabRegistry(): CollabRegistry {
  if (!singleton) {
    singleton = new CollabRegistry();
    // 周期清理超时 guest 与离线 host，定时器不阻止进程退出
    const timer = setInterval(() => {
      singleton?.sweep();
    }, 60_000);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }
  return singleton;
}

/** 测试注入注册表实例 */
export function setCollabRegistryForTests(registry: CollabRegistry | null): void {
  singleton = registry;
}

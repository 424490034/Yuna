/**
 * 本地多端协作注册表：在主进程内存中维护房间、guest 连接与会话增量。
 * 同机多窗口通过 nodeServer RPC 与主进程 EventEmitter 交互，不依赖外部服务。
 */
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { needsResync, opsAfter } from './opLogCore';
import { createRoomSecrets } from './cryptoCore';
import {
  createRoomRecord,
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
import { CollabRelayGuestSession } from './relayGuestSession';
import { buildByeFrame, buildOpFrame } from './frameBuilders';
import {
  buildInitialFrames,
  createHostPseudoGuest,
  deliverFrame,
  drainGuestQueue,
  guestChannel,
  guestEndedChannel,
  syncRoom,
  type CollabSyncContext,
} from './collabSyncCore';
import type { CollabEntry, CollabHostFrame, CollabResult, CollabShareScope } from './types';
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
}

/** 创建结果 */
export interface CollabCreateResult {
  /** 房间视图 */
  room: ReturnType<typeof roomView>;
  /** host 标识 */
  hostId: string;
  /** 初始帧（welcome + 快照 + state） */
  frames: CollabHostFrame[];
}

/** 加入结果 */
export interface CollabJoinResult {
  /** 房间视图 */
  room: ReturnType<typeof roomView>;
  /** guest 视图 */
  guest: ReturnType<typeof guestView>;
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

/** 本地协作注册表 */
export class CollabRegistry {
  private readonly rooms = new Map<string, CollabRoomRecord>();
  private readonly hostRooms = new Map<string, string>();
  private readonly guestRooms = new Map<string, string>();
  private readonly relayGuests = new Map<string, CollabRelayGuestSession>();
  private readonly subscriptions = new Map<string, () => void>();
  private readonly syncTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly events = new EventEmitter();
  private readonly source: CollabSessionSource;
  private readonly settings: CollabSettings;
  private readonly relayFactory: ((config: { url: string; token?: string }) => CollabRelayClient) | undefined;
  private readonly relaySocketFactory: RelaySocketFactory | undefined;
  private readonly now: () => number;
  private readonly syncContext: CollabSyncContext;

  constructor(options?: {
    source?: CollabSessionSource;
    settings?: CollabSettings;
    relayFactory?: (config: { url: string; token?: string }) => CollabRelayClient;
    relaySocketFactory?: RelaySocketFactory;
    now?: () => number;
  }) {
    this.source = options?.source ?? createIdeSessionSource();
    this.settings = options?.settings ?? defaultCollabSettings();
    this.relayFactory = options?.relayFactory;
    this.relaySocketFactory = options?.relaySocketFactory;
    this.now = options?.now ?? (() => Date.now());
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
    this.endRoomByHost(hostId, 'welcome-replaced');
    const secrets = createRoomSecrets(input.passphrase);
    const record = createRoomRecord({
      hostId,
      sessionId: input.sessionId,
      readOnly: input.readOnly ?? true,
      ...(input.scope ? { scope: input.scope } : {}),
      ...(secrets ? { secrets } : {}),
      now: this.now(),
    });
    this.fillSnapshot(record, raw);
    this.attachRelay(record, input);
    this.registerRoom(record);
    const guest = createHostPseudoGuest(record);
    const frames = buildInitialFrames(record, guest);
    this.mirrorFrames(record, frames);
    return collabOk({ room: roomView(record), hostId, frames });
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
    const frames = buildInitialFrames(room, guest);
    this.mirrorFrames(room, frames);
    return collabOk({ room: roomView(room), guest: guestView(guest), frames });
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
    this.relayGuests.get(input.guestId)?.dispose();
    try {
      const session = new CollabRelayGuestSession({
        roomId: input.roomId,
        guestId: input.guestId,
        ...(input.displayName ? { displayName: input.displayName } : {}),
        ...(input.passphrase ? { passphrase: input.passphrase } : {}),
        config: parsed.value,
        ...(this.relaySocketFactory ? { socketFactory: this.relaySocketFactory } : {}),
        events: this.events,
        queueLimits: { maxFrames: this.settings.maxQueueFrames, maxBytes: this.settings.maxQueueBytes },
        now: this.now,
      });
      this.relayGuests.set(input.guestId, session);
      return collabOk({ room: session.roomView(), guest: session.guestView(), frames: [] });
    } catch {
      return collabFail('relay-invalid', 'relay 连接初始化失败');
    }
  }

  /** 离开房间；host 离开会结束整房 */
  leave(actorId: string): CollabResult<{ ended: boolean }> {
    const relayGuest = this.relayGuests.get(actorId);
    if (relayGuest) {
      relayGuest.dispose();
      this.relayGuests.delete(actorId);
      return collabOk({ ended: false });
    }
    const located = this.locate(actorId);
    if (!located) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const { room, role } = located;
    const result = leaveRoomRecord(room, actorId);
    if (role === 'guest') {
      this.guestRooms.delete(actorId);
    }
    if (result.ended) {
      this.endRoom(room.roomId, 'host-left');
    }
    return collabOk({ ended: result.ended });
  }

  /** 停止共享：guest 调用会被权限层拒绝 */
  stopShare(actorId: string): CollabResult<{ ended: true }> {
    const located = this.locate(actorId);
    if (!located) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const check = stopShareRecord(located.room, actorId);
    if (!check.ok) {
      return check;
    }
    this.endRoom(located.room.roomId, 'host-stopped');
    return collabOk({ ended: true });
  }

  /** 修改共享范围（仅 host） */
  updateScope(actorId: string, scope: CollabShareScope): CollabResult<true> {
    const located = this.locate(actorId);
    if (!located) {
      return collabFail('not-found', '当前不在任何房间');
    }
    return updateScopeRecord(located.room, actorId, scope);
  }

  /** host 换房（清理旧 guest 与旧订阅） */
  switchRoom(actorId: string, input: { sessionId: string }): CollabResult<CollabCreateResult> {
    const located = this.locate(actorId);
    if (!located) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const raw = this.source.readEntries(input.sessionId);
    if (!raw) {
      return collabFail('session-unavailable', '目标会话尚未加载到主进程');
    }
    const switched = switchRoomRecord(located.room, actorId, { sessionId: input.sessionId, now: this.now() });
    if (!switched.ok) {
      return switched;
    }
    const next = switched.value;
    this.endRoom(located.room.roomId, 'host-switched');
    this.fillSnapshot(next, raw);
    this.registerRoom(next);
    const guest = createHostPseudoGuest(next);
    const frames = buildInitialFrames(next, guest);
    this.mirrorFrames(next, frames);
    return collabOk({ room: roomView(next), hostId: next.hostId, frames });
  }

  /** 查询当前角色状态并取出待消费帧 */
  status(actorId: string): CollabResult<CollabStatusResult> {
    const relayGuest = this.relayGuests.get(actorId);
    if (relayGuest) {
      const polled = relayGuest.poll(0);
      return collabOk({
        room: polled.room,
        role: 'guest',
        guest: relayGuest.guestView(),
        frames: polled.frames,
        resync: polled.resync,
      });
    }
    const located = this.locate(actorId);
    if (!located) {
      return collabFail('not-found', '当前不在任何房间');
    }
    const { room, role } = located;
    if (role === 'guest') {
      const guest = room.guests.get(actorId);
      if (!guest) {
        return collabFail('not-found', 'guest 已不在房间');
      }
      touchGuest(room, guest.guestId, this.now());
      return collabOk({
        room: roomView(room),
        role,
        guest: guestView(guest),
        frames: drainGuestQueue(guest),
        resync: guest.resyncRequired,
      });
    }
    room.lastHostSeenAt = this.now();
    return collabOk({ room: roomView(room), role, guests: this.listGuests(room), frames: [], resync: false });
  }

  /** guest 按序号拉取增量；日志缺口或强制快照时返回快照重同步 */
  pollGuest(guestId: string, afterSeq: number, options?: { forceSnapshot?: boolean }): CollabResult<CollabStatusResult> {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest) {
      const polled = relayGuest.poll(afterSeq, options?.forceSnapshot);
      return collabOk({
        room: polled.room,
        role: 'guest',
        guest: relayGuest.guestView(),
        frames: polled.frames,
        resync: polled.resync,
      });
    }
    const roomId = this.guestRooms.get(guestId);
    const room = roomId ? this.rooms.get(roomId) : undefined;
    const guest = room?.guests.get(guestId);
    if (!room || !guest) {
      return collabFail('not-found', 'guest 已不在房间');
    }
    touchGuest(room, guestId, this.now());
    if (options?.forceSnapshot || guest.resyncRequired || needsResync(room.log, afterSeq)) {
      resetGuestReplica(guest, room.entries, room.log.nextSeq - 1);
      return collabOk({
        room: roomView(room),
        role: 'guest',
        guest: guestView(guest),
        frames: buildInitialFrames(room, guest),
        resync: true,
      });
    }
    const frames: CollabHostFrame[] = [];
    for (const op of opsAfter(room.log, Math.max(afterSeq, guest.lastSeq))) {
      frames.push(buildOpFrame(room, op));
      guest.lastSeq = Math.max(guest.lastSeq, op.seq);
    }
    return collabOk({ room: roomView(room), role: 'guest', guest: guestView(guest), frames, resync: false });
  }

  /** 订阅 guest 推送帧（SSE/长连接使用），返回取消函数 */
  subscribeGuest(guestId: string, sink: CollabFrameSink): () => void {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest) {
      return relayGuest.subscribe(sink);
    }
    const roomId = this.guestRooms.get(guestId);
    const room = roomId ? this.rooms.get(roomId) : undefined;
    const guest = room?.guests.get(guestId);
    if (!guest) {
      return () => undefined;
    }
    for (const item of drainGuestQueue(guest)) {
      sink(item);
    }
    const channel = guestChannel(guestId);
    this.events.on(channel, sink);
    return () => {
      this.events.off(channel, sink);
    };
  }

  /** 强制 guest 重新同步：本地返回快照帧，relay 向 host 请求快照 */
  resyncGuest(guestId: string): CollabResult<CollabStatusResult> {
    const relayGuest = this.relayGuests.get(guestId);
    if (relayGuest) {
      relayGuest.requestResync();
      return collabOk({
        room: relayGuest.roomView(),
        role: 'guest',
        guest: relayGuest.guestView(),
        frames: [],
        resync: true,
      });
    }
    return this.pollGuest(guestId, 0, { forceSnapshot: true });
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
      client.setBinding({
        roomId: record.roomId,
        senderId: record.hostId,
        role: 'host',
        ...(record.secrets ? { key: record.secrets.key, salt: record.secrets.salt, verifier: record.secrets.verifier } : {}),
      });
      client.setEvents({
        onFrame: (frame, meta) => {
          handleRelayGuestFrame({
            room: record,
            frame,
            meta,
            publish: (next, targetId) => client.publishFrame(next, { targetId }),
          });
        },
        onPeer: peer => {
          if (peer.role === 'guest') {
            publishRelaySnapshot({
              room: record,
              guestId: peer.peerId,
              displayName: peer.displayName,
              publish: (next, targetId) => client.publishFrame(next, { targetId }),
            });
          }
        },
      });
      record.relay = client;
      record.relay.connect();
    } catch {
      record.relay = undefined;
    }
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
      this.events.emit(guestEndedChannel(guest.guestId), reason);
    }
    for (const guestId of room.guests.keys()) {
      this.guestRooms.delete(guestId);
    }
    this.hostRooms.delete(room.hostId);
    room.relay?.publishFrame(bye);
    room.relay?.close();
    this.rooms.delete(roomId);
  }

  /** 结束指定 host 的旧房间 */
  private endRoomByHost(hostId: string, reason: string): void {
    const roomId = this.hostRooms.get(hostId);
    if (roomId) {
      this.endRoom(roomId, reason);
    }
  }

  /** 定位 actor 所在房间 */
  private locate(actorId: string): { room: CollabRoomRecord; role: 'host' | 'guest' } | null {
    const hostRoom = this.hostRooms.get(actorId);
    if (hostRoom) {
      const room = this.rooms.get(hostRoom);
      if (room) {
        return { room, role: 'host' };
      }
    }
    const guestRoom = this.guestRooms.get(actorId);
    const room = guestRoom ? this.rooms.get(guestRoom) : undefined;
    return room ? { room, role: 'guest' } : null;
  }

  /** 防抖调度会话同步 */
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

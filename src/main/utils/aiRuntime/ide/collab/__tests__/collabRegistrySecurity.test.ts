/**
 * 协作连接令牌、poll ack 语义、房间隔离与事件类型校验。
 */
import { CollabRegistry } from '../collabRegistry';
import { requireConnectionRole } from '../connectionCore';
import { checkHostFrameDelivery, createRoomRecord } from '../roomCore';
import type { CollabSessionSource } from '../sessionSource';
import type { CollabEntry, CollabFrame, CollabHostFrame } from '../types';

/** 可手动触发变化的假会话源 */
interface FakeSource extends CollabSessionSource {
  /** 替换会话条目 */
  setEntries: (next: CollabEntry[]) => void;
  /** 触发线程事件 */
  emit: () => void;
}

/** 创建假会话源 */
function createFakeSource(initial: CollabEntry[]): FakeSource {
  let entries = initial;
  const listeners = new Set<() => void>();
  return {
    readEntries: () => entries,
    subscribe: (_sessionId, sink) => {
      listeners.add(sink);
      return () => {
        listeners.delete(sink);
      };
    },
    setEntries: (next) => {
      entries = next;
    },
    emit: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

/** 基础条目 */
const BASE_ENTRIES: CollabEntry[] = [{ id: 'e1', kind: 'message', role: 'user', content: 'hello' }];

/** 提取 op 帧里的序号 */
function opSeqs(frames: CollabHostFrame[]): number[] {
  return frames
    .filter((frame): frame is CollabHostFrame & { t: 'op' } => frame.t === 'op')
    .map(frame => frame.op.seq);
}

describe('CollabRegistry security and ack', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('签发连接令牌且授权只信服务端角色', () => {
    const registry = new CollabRegistry({ source: createFakeSource(BASE_ENTRIES) });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    const joined = registry.joinRoom({ roomId, guestId: 'g1' });
    if (!joined.ok) {
      throw new Error('join failed');
    }
    const host = registry.resolveConnection(created.value.connectionToken);
    const guest = registry.resolveConnection(joined.value.connectionToken);
    expect(host.ok).toBe(true);
    expect(guest.ok).toBe(true);
    if (!host.ok || !guest.ok) {
      return;
    }
    expect(requireConnectionRole(host.value, 'host').ok).toBe(true);
    expect(requireConnectionRole(guest.value, 'host').ok).toBe(false);
    expect(registry.stopShare(roomId, guest.value.principalId).ok).toBe(false);
    expect(registry.stopShare(roomId, host.value.principalId).ok).toBe(true);
    expect(registry.resolveConnection(created.value.connectionToken).ok).toBe(false);
    registry.dispose();
  });

  it('poll 在 ack 前重复返回同一批帧，ack 后只返回新帧', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    const joined = registry.joinRoom({ roomId, guestId: 'g1' });
    if (!joined.ok) {
      throw new Error('join failed');
    }
    const snapshot = registry.pollGuest(roomId, 'g1', 0, { forceSnapshot: true });
    if (!snapshot.ok) {
      throw new Error('snapshot failed');
    }
    registry.pollGuest(roomId, 'g1', 0, { ackCursor: snapshot.value.nextCursor });

    source.setEntries([...BASE_ENTRIES, { id: 'e2', kind: 'message', content: 'next' }]);
    source.emit();
    jest.advanceTimersByTime(100);

    const first = registry.pollGuest(roomId, 'g1', 0);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      return;
    }
    expect(opSeqs(first.value.frames)).toEqual([1]);
    expect(first.value.nextCursor).toBeGreaterThan(0);

    const repeat = registry.pollGuest(roomId, 'g1', 0);
    expect(repeat.ok).toBe(true);
    if (repeat.ok) {
      expect(opSeqs(repeat.value.frames)).toEqual([1]);
    }

    const acked = registry.pollGuest(roomId, 'g1', 0, { ackCursor: first.value.nextCursor });
    expect(acked.ok).toBe(true);
    if (acked.ok) {
      expect(acked.value.frames).toEqual([]);
    }

    source.setEntries([
      ...BASE_ENTRIES,
      { id: 'e2', kind: 'message', content: 'next' },
      { id: 'e3', kind: 'message', content: 'later' },
    ]);
    source.emit();
    jest.advanceTimersByTime(100);
    const next = registry.pollGuest(roomId, 'g1', 0, { ackCursor: first.value.nextCursor });
    expect(next.ok).toBe(true);
    if (next.ok) {
      expect(opSeqs(next.value.frames)).toEqual([2]);
    }
    registry.dispose();
  });

  it('SSE 断线后 poll 能补回未确认帧', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    registry.joinRoom({ roomId, guestId: 'g1' });
    const snapshot = registry.pollGuest(roomId, 'g1', 0, { forceSnapshot: true });
    if (!snapshot.ok) {
      throw new Error('snapshot failed');
    }
    registry.pollGuest(roomId, 'g1', 0, { ackCursor: snapshot.value.nextCursor });
    const received: CollabHostFrame[] = [];
    const unsubscribe = registry.subscribeGuest(roomId, 'g1', frame => received.push(frame));
    source.setEntries([...BASE_ENTRIES, { id: 'e2', kind: 'message', content: 'next' }]);
    source.emit();
    jest.advanceTimersByTime(100);
    expect(opSeqs(received)).toEqual([1]);
    unsubscribe();

    const recovered = registry.pollGuest(roomId, 'g1', 0);
    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(opSeqs(recovered.value.frames)).toEqual([1]);
    }
    registry.dispose();
  });

  it('同 guestId 加入不同房间时事件只广播给本房间成员', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source });
    const createdA = registry.createRoom({ hostId: 'host-a', sessionId: 'thread-a' });
    const createdB = registry.createRoom({ hostId: 'host-b', sessionId: 'thread-b' });
    if (!createdA.ok || !createdB.ok) {
      throw new Error('create failed');
    }
    const roomA = createdA.value.room.roomId;
    const roomB = createdB.value.room.roomId;
    registry.joinRoom({ roomId: roomA, guestId: 'shared' });
    registry.joinRoom({ roomId: roomB, guestId: 'shared' });
    const receivedA: CollabHostFrame[] = [];
    const receivedB: CollabHostFrame[] = [];
    registry.subscribeGuest(roomA, 'shared', frame => receivedA.push(frame));
    registry.subscribeGuest(roomB, 'shared', frame => receivedB.push(frame));

    const updated = registry.updateScope(roomA, 'host-a', 'room');
    expect(updated.ok).toBe(true);
    expect(opSeqs(receivedA)).toEqual([1]);
    expect(receivedB).toEqual([]);
    registry.dispose();
  });

  it('拒绝跨房间/跨会话与不支持的 guest 事件类型', () => {
    const room = createRoomRecord({ roomId: 'room-1', hostId: 'h1', sessionId: 'thread-1' });
    const wrongRoom: CollabFrame = {
      v: 1,
      sessionId: 'thread-1',
      seq: 0,
      t: 'welcome',
      roomId: 'other-room',
      entryCount: 0,
      snapshotDigest: 'a'.repeat(64),
      readOnly: true,
      displayName: 'g',
      baseSeq: 1,
    };
    const wrongSession: CollabFrame = {
      v: 1,
      sessionId: 'other-thread',
      seq: 1,
      t: 'op',
      op: { seq: 1, kind: 'scope-update', scope: 'room' },
    };
    const guestFrame: CollabFrame = {
      v: 1,
      sessionId: 'thread-1',
      seq: 0,
      t: 'hello',
      roomId: 'room-1',
      displayName: 'g',
    };
    const roomMismatch = checkHostFrameDelivery(room, wrongRoom);
    expect(roomMismatch.ok).toBe(false);
    if (!roomMismatch.ok) {
      expect(roomMismatch.message).toContain('房间号');
    }
    const sessionMismatch = checkHostFrameDelivery(room, wrongSession);
    expect(sessionMismatch.ok).toBe(false);
    if (!sessionMismatch.ok) {
      expect(sessionMismatch.message).toContain('会话');
    }
    const unsupported = checkHostFrameDelivery(room, guestFrame);
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) {
      expect(unsupported.message).toContain('不支持事件类型');
    }
  });
});

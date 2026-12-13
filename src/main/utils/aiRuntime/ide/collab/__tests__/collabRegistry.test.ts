/**
 * 本地协作注册表：快照加入、增量同步、权限、换房与超时清理测试。
 */
import { CollabRegistry } from '../collabRegistry';
import type { CollabSessionSource } from '../sessionSource';
import { defaultCollabSettings } from '../settingsCore';
import { COLLAB_MAX_FRAME_BYTES, type CollabEntry } from '../types';
import { estimateJsonBytes } from '../queueCore';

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
const BASE_ENTRIES: CollabEntry[] = [{ id: 'e1', kind: 'message', text: 'hello' }];

describe('CollabRegistry', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates a room and sends welcome, snapshot and state frames', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source, settings: defaultCollabSettings() });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.value.room.entryCount).toBe(1);
    expect(created.value.frames.map((frame) => frame.t)).toEqual([
      'welcome',
      'snapshot-chunk',
      'state',
    ]);
    registry.dispose();
  });

  it('rejects write token submission for local guests without leaking the token', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source, settings: defaultCollabSettings() });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1', writeToken: 'write-secret' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    const joined = registry.joinRoom({ roomId, guestId: 'g1' });
    expect(joined.ok).toBe(true);
    const result = registry.submitWriteToken(roomId, 'g1', 'write-secret');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).not.toContain('write-secret');
    }
    registry.dispose();
  });

  it('joins a room, rejects wrong passphrase and syncs increments', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source, settings: defaultCollabSettings() });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1', passphrase: 'pw' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    expect(registry.joinRoom({ roomId, guestId: 'g1', passphrase: 'bad' }).ok).toBe(false);
    const joined = registry.joinRoom({ roomId, guestId: 'g1', displayName: 'Guest', passphrase: 'pw' });
    expect(joined.ok).toBe(true);
    if (!joined.ok) {
      return;
    }
    expect(joined.value.guest.readOnly).toBe(true);
    source.setEntries([...BASE_ENTRIES, { id: 'e2', kind: 'message', text: 'next' }]);
    source.emit();
    jest.advanceTimersByTime(100);
    const status = registry.status(roomId, 'g1');
    expect(status.ok).toBe(true);
    if (status.ok) {
      const opFrames = status.value.frames.filter((frame) => frame.t === 'op');
      expect(opFrames).toHaveLength(1);
    }
    registry.dispose();
  });

  it('rejects guest stop-share and scope changes', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    registry.joinRoom({ roomId, guestId: 'g1' });
    const stop = registry.stopShare(roomId, 'g1');
    expect(stop.ok).toBe(false);
    if (!stop.ok) {
      expect(stop.code).toBe('forbidden');
    }
    expect(registry.status(roomId, 'h1').ok).toBe(true);
    const scope = registry.updateScope(roomId, 'g1', 'room');
    expect(scope.ok).toBe(false);
    registry.dispose();
  });

  it('switches room and cleans up old guests', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const registry = new CollabRegistry({ source });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    registry.joinRoom({ roomId, guestId: 'g1' });
    const switched = registry.switchRoom(roomId, 'h1', { sessionId: 'thread-2' });
    expect(switched.ok).toBe(true);
    expect(registry.status(roomId, 'g1').ok).toBe(false);
    if (!switched.ok) {
      throw new Error('switch failed');
    }
    const hostStatus = registry.status(switched.value.room.roomId, 'h1');
    expect(hostStatus.ok).toBe(true);
    if (hostStatus.ok) {
      expect(hostStatus.value.room.sessionId).toBe('thread-2');
    }
    registry.dispose();
  });

  it('sweeps timed-out guests and offline hosts', () => {
    let now = 1_000;
    const source = createFakeSource(BASE_ENTRIES);
    const settings = { ...defaultCollabSettings(), guestTimeoutMs: 10, hostOfflineTimeoutMs: 50 };
    const registry = new CollabRegistry({ source, settings, now: () => now });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    registry.joinRoom({ roomId, guestId: 'g1' });
    now += 20;
    expect(registry.sweep().removedGuests).toEqual(['g1']);
    expect(registry.status(roomId, 'g1').ok).toBe(false);
    now += 100;
    expect(registry.sweep().endedRooms).toHaveLength(1);
    expect(registry.status(roomId, 'h1').ok).toBe(false);
  });

  it('大条目快照按字节预算分块，单帧不超过协议上限', () => {
    const entries = Array.from({ length: 50 }, (_, index) => ({
      id: `e${index}`,
      kind: 'message',
      content: 'x'.repeat(20_000),
    }));
    const source = createFakeSource(entries);
    const registry = new CollabRegistry({ source });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const snapshots = created.value.frames.filter((frame) => frame.t === 'snapshot-chunk');
    expect(snapshots.length).toBeGreaterThan(1);
    for (const frame of snapshots) {
      expect(estimateJsonBytes(frame)).toBeLessThanOrEqual(COLLAB_MAX_FRAME_BYTES);
    }
    const joined = registry.joinRoom({ roomId: created.value.room.roomId, guestId: 'g1' });
    expect(joined.ok).toBe(true);
    if (joined.ok) {
      const joinedSnapshots = joined.value.frames.filter((frame) => frame.t === 'snapshot-chunk');
      for (const frame of joinedSnapshots) {
        expect(estimateJsonBytes(frame)).toBeLessThanOrEqual(COLLAB_MAX_FRAME_BYTES);
      }
    }
    registry.dispose();
  });

  it('replaces a rewritten transcript entry by identity instead of duplicating it', () => {
    const source = createFakeSource([
      { id: 'e1', kind: 'message', text: 'a' },
      { id: 'e2', kind: 'message', text: 'b' },
    ]);
    const registry = new CollabRegistry({ source, settings: defaultCollabSettings() });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    registry.joinRoom({ roomId, guestId: 'g1' });
    // info 先消费加入时的 welcome/snapshot/state，避免与后续增量混在一起
    registry.status(roomId, 'g1');
    // 同 id 内容被改写（如续读重开），按身份覆盖而非追加
    source.setEntries([
      { id: 'e1', kind: 'message', text: 'a' },
      { id: 'e2', kind: 'message', text: 'b2' },
    ]);
    source.emit();
    jest.advanceTimersByTime(100);
    const status = registry.status(roomId, 'g1');
    expect(status.ok).toBe(true);
    if (!status.ok) {
      return;
    }
    expect(status.value.resync).toBe(false);
    const opFrames = status.value.frames.filter((frame) => frame.t === 'op');
    expect(opFrames).toHaveLength(1);
    if (opFrames[0]?.t === 'op') {
      expect(opFrames[0].op.entryId).toBe('e2');
      expect(opFrames[0].op.entry?.text).toBe('b2');
    }
    expect(status.value.guest?.entryCount).toBe(2);
    registry.dispose();
  });

  it('marks a guest for resync when its queue overflows', () => {
    const source = createFakeSource(BASE_ENTRIES);
    const settings = { ...defaultCollabSettings(), maxQueueFrames: 1 };
    const registry = new CollabRegistry({ source, settings });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    registry.joinRoom({ roomId, guestId: 'g1' });
    source.setEntries([
      ...BASE_ENTRIES,
      { id: 'e2' },
      { id: 'e3' },
      { id: 'e4' },
      { id: 'e5' },
    ]);
    source.emit();
    jest.advanceTimersByTime(100);
    const status = registry.status(roomId, 'g1');
    expect(status.ok).toBe(true);
    if (status.ok) {
      expect(status.value.resync).toBe(true);
    }
    const resynced = registry.pollGuest(roomId, 'g1', 0);
    expect(resynced.ok).toBe(true);
    if (resynced.ok) {
      expect(resynced.value.resync).toBe(true);
      expect(resynced.value.guest?.entryCount).toBe(5);
    }
    registry.dispose();
  });
});

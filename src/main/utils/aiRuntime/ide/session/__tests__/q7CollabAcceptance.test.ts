/**
 * @jest-environment node
 */
// info 六期 Q7 协作验收：双端 resync 与结束共享无残留连接

import { CollabRegistry } from '../../collab/collabRegistry';
import type { CollabSessionSource } from '../../collab/sessionSource';
import { defaultCollabSettings } from '../../collab/settingsCore';
import type { CollabEntry } from '../../collab/types';

/** 可手动触发变化的假会话源 */
interface FakeSource extends CollabSessionSource {
  /** 替换会话条目 */
  setEntries: (next: CollabEntry[]) => void;
  /** 触发订阅回调 */
  emit: () => void;
  /** 当前订阅者数量 */
  listenerCount: () => number;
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
    listenerCount: () => listeners.size,
  };
}

describe('Q7 协作双端 resync 与连接清理', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('双端 resync 后条目一致，结束共享无残留连接', () => {
    const source = createFakeSource([
      { id: 'e1', kind: 'message', text: 'hello' },
      { id: 'e2', kind: 'message', text: 'world' },
      { id: 'e3', kind: 'message', text: '!' },
    ]);
    const registry = new CollabRegistry({ source, settings: defaultCollabSettings() });
    const created = registry.createRoom({ hostId: 'h1', sessionId: 'thread-1' });
    if (!created.ok) {
      throw new Error('create failed');
    }
    const roomId = created.value.room.roomId;
    const joined = registry.joinRoom({ roomId, guestId: 'g1' });
    if (!joined.ok) {
      throw new Error('join failed');
    }

    source.setEntries([{ id: 'e1', kind: 'message', text: 'hello' }]);
    source.emit();
    jest.advanceTimersByTime(100);

    const guestStatus = registry.status(roomId, 'g1');
    expect(guestStatus.ok).toBe(true);
    if (guestStatus.ok) {
      expect(guestStatus.value.resync).toBe(true);
    }
    const polled = registry.pollGuest(roomId, 'g1', 0);
    expect(polled.ok).toBe(true);
    if (polled.ok) {
      expect(polled.value.resync).toBe(true);
      expect(polled.value.guest?.entryCount).toBe(1);
    }
    const syncedStatus = registry.status(roomId, 'g1');
    expect(syncedStatus.ok).toBe(true);
    if (syncedStatus.ok) {
      expect(syncedStatus.value.resync).toBe(false);
      expect(syncedStatus.value.guest?.entryCount).toBe(1);
    }
    const hostStatus = registry.status(roomId, 'h1');
    expect(hostStatus.ok).toBe(true);
    if (hostStatus.ok) {
      expect(hostStatus.value.room.entryCount).toBe(1);
    }

    expect(registry.resolveConnection(created.value.connectionToken).ok).toBe(true);
    expect(registry.resolveConnection(joined.value.connectionToken).ok).toBe(true);
    expect(registry.stopShare(roomId, 'h1').ok).toBe(true);
    expect(registry.resolveConnection(created.value.connectionToken).ok).toBe(false);
    expect(registry.resolveConnection(joined.value.connectionToken).ok).toBe(false);
    expect(registry.hasRoomMember(roomId, 'h1')).toBe(false);
    expect(registry.hasRoomMember(roomId, 'g1')).toBe(false);
    expect(source.listenerCount()).toBe(0);
    registry.dispose();
  });
});

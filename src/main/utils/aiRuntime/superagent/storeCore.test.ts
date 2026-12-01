// info Super-agent SQLite 基础存储单测：WAL、目录锁、建表、Trigger 读写与幂等

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openSuperAgentStore } from './storeCore';
import type { TriggerRecord } from './storeCore';

/** 建一个临时状态目录，测试结束清理 */
function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'sa-store-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** 组装一条 Trigger 记录 */
function makeTrigger(overrides: Partial<TriggerRecord> = {}): TriggerRecord {
  return {
    id: 'trg-1',
    source: 'github',
    sourceId: 'acme/web',
    actor: 'alice',
    human: true,
    objectId: 'pr-238',
    threadKey: 'github:pr:acme/web:238',
    preview: '登录接口 500',
    at: '2026-11-29T10:12:00Z',
    payload: '{}',
    disposition: 'pending',
    nodeId: 'local',
    ...overrides,
  };
}

describe('storeCore 建表与 WAL', () => {
  it('打开后 WAL 生效', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      expect(store.journalMode()).toBe('wal');
      store.close();
    });
  });

  it('表结构含 node_id 且默认 local', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      const cols = store.listColumns('trigger_row');
      expect(cols).toEqual(expect.arrayContaining(['id', 'node_id', 'thread_key']));
      store.close();
    });
  });
});

describe('storeCore 目录锁', () => {
  it('第二个实例拿锁失败', () => {
    withTempDir((dir) => {
      const first = openSuperAgentStore(dir);
      expect(() => openSuperAgentStore(dir)).toThrow();
      first.close();
      // info 首个释放后应能再打开
      const re = openSuperAgentStore(dir);
      expect(re.journalMode()).toBe('wal');
      re.close();
    });
  });
});

describe('storeCore Trigger 读写', () => {
  it('写入后可按 id 读回', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      expect(store.insertTrigger(makeTrigger())).toBe('stored');
      const got = store.getTrigger('trg-1');
      expect(got?.preview).toBe('登录接口 500');
      expect(got?.nodeId).toBe('local');
      store.close();
    });
  });

  it('重复 id 返回 duplicate 且不覆盖', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      store.insertTrigger(makeTrigger({ preview: 'first' }));
      expect(store.insertTrigger(makeTrigger({ preview: 'second' }))).toBe('duplicate');
      expect(store.getTrigger('trg-1')?.preview).toBe('first');
      store.close();
    });
  });

  it('按 threadKey 列出 Trigger 且最新优先', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      store.insertTrigger(makeTrigger({ id: 'a', at: '2026-11-29T10:00:00Z' }));
      store.insertTrigger(makeTrigger({ id: 'b', at: '2026-11-29T10:30:00Z' }));
      const rows = store.listTriggersByThread('github:pr:acme/web:238');
      expect(rows.map((r) => r.id)).toEqual(['b', 'a']);
      store.close();
    });
  });

  it('被过滤的 Trigger 也落库并记原因码', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      store.insertTrigger(
        makeTrigger({ id: 'f1', disposition: 'filtered', filterCode: 'senderNotMember' }),
      );
      const got = store.getTrigger('f1');
      expect(got?.disposition).toBe('filtered');
      expect(got?.filterCode).toBe('senderNotMember');
      store.close();
    });
  });

  it('关闭后重开数据仍在', () => {
    withTempDir((dir) => {
      const s1 = openSuperAgentStore(dir);
      s1.insertTrigger(makeTrigger({ id: 'persist' }));
      s1.close();
      const s2 = openSuperAgentStore(dir);
      expect(s2.getTrigger('persist')?.id).toBe('persist');
      s2.close();
    });
  });
});

describe('storeCore Trigger 计数', () => {
  it('按窗口统计收到、被过滤与丢弃', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      store.insertTrigger(makeTrigger({ id: 'ok-1', at: '2026-11-29T10:00:00Z' }));
      store.insertTrigger(
        makeTrigger({ id: 'ok-2', at: '2026-11-29T11:00:00Z', disposition: 'pending' }),
      );
      store.insertTrigger(
        makeTrigger({
          id: 'flt-1',
          at: '2026-11-29T12:00:00Z',
          disposition: 'filtered',
          filterCode: 'senderNotMember',
        }),
      );
      store.insertTrigger(makeTrigger({ id: 'old', at: '2026-11-01T00:00:00Z' }));

      expect(store.countTriggersSince('2026-11-29T00:00:00Z')).toEqual({
        received: 3,
        filtered: 1,
        dropped: 0,
      });
      // info 窗口之外的事件不计入
      expect(store.countTriggersSince('2026-11-30T00:00:00Z')).toEqual({
        received: 0,
        filtered: 0,
        dropped: 0,
      });
      store.close();
    });
  });
});

describe('storeCore 交回记录', () => {  it('同一工单对同一 Trigger 只能交回一次（重启后仍成立）', () => {
    withTempDir((dir) => {
      const s1 = openSuperAgentStore(dir);
      expect(
        s1.insertHandback({ ticketId: 'T-1', triggerId: 'trg-1', reason: 'beyond', at: 1, nodeId: 'local' }),
      ).toBe(true);
      // info 重复交回被拒
      expect(
        s1.insertHandback({ ticketId: 'T-1', triggerId: 'trg-1', reason: 'again', at: 2, nodeId: 'local' }),
      ).toBe(false);
      expect(s1.hasHandback('T-1', 'trg-1')).toBe(true);
      s1.close();

      // info 重启后仍然记录在案
      const s2 = openSuperAgentStore(dir);
      expect(s2.hasHandback('T-1', 'trg-1')).toBe(true);
      expect(s2.listHandbacksByTrigger('trg-1').map((r) => r.reason)).toEqual(['beyond']);
      s2.close();
    });
  });

  it('可按 Trigger 列出全部拥有者的交回记录', () => {
    withTempDir((dir) => {
      const store = openSuperAgentStore(dir);
      store.insertHandback({ ticketId: 'T-1', triggerId: 'trg-9', reason: 'a', at: 1, nodeId: 'local' });
      store.insertHandback({ ticketId: 'T-2', triggerId: 'trg-9', reason: 'b', at: 2, nodeId: 'local' });
      store.insertHandback({ ticketId: 'T-3', triggerId: 'trg-8', reason: 'c', at: 3, nodeId: 'local' });
      expect(store.listHandbacksByTrigger('trg-9').map((r) => r.ticketId)).toEqual(['T-1', 'T-2']);
      store.close();
    });
  });
});

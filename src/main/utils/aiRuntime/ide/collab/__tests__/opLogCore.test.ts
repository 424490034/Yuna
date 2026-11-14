/**
 * 增量日志剪枝、resync 判定与幂等重放测试。
 */
import {
  appendEntryOps,
  appendOp,
  createOpLog,
  createReplicaState,
  needsResync,
  opsAfter,
  replayOps,
} from '../opLogCore';

describe('collab op log', () => {
  it('prunes old ops and reports resync gap', () => {
    const log = createOpLog({ maxOps: 2, maxBytes: 1024 * 1024 });
    appendEntryOps(log, [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]);
    expect(log.ops.map((op) => op.seq)).toEqual([3, 4]);
    expect(log.baseSeq).toBe(3);
    expect(needsResync(log, 1)).toBe(true);
    expect(needsResync(log, 2)).toBe(false);
    expect(needsResync(log, 99)).toBe(true);
  });

  it('replays ops idempotently including upserts', () => {
    const log = createOpLog();
    appendEntryOps(log, [{ id: 'a', text: 'one' }]);
    appendEntryOps(log, [{ id: 'b', text: 'two' }]);
    const state = createReplicaState();
    const first = replayOps(state, log.ops);
    expect(first.applied).toBe(2);
    expect(state.entries).toHaveLength(2);
    const second = replayOps(state, log.ops);
    expect(second.applied).toBe(0);
    expect(state.entries).toHaveLength(2);
    appendEntryOps(log, [{ id: 'a', text: 'updated' }]);
    replayOps(state, opsAfter(log, state.lastSeq));
    expect(state.entries).toHaveLength(2);
    expect(state.entries[0]).toEqual({ id: 'a', text: 'updated' });
  });

  it('rejects duplicate sequence numbers', () => {
    const log = createOpLog();
    appendEntryOps(log, [{ id: 'a' }]);
    const duplicate = appendOp(log, { seq: 1, kind: 'entry-append', entryId: 'a', entry: { id: 'a' } });
    expect(duplicate.accepted).toBe(false);
    expect(duplicate.duplicate).toBe(true);
  });
});

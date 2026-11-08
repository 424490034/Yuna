import {
  SUBAGENT_TOMBSTONE_SUFFIX,
  getAgentTombstonePath,
  serializeTombstoneRecord,
  parseTombstoneRecord,
  mergeTombstonesIntoRoster,
  type SubagentTombstoneRecord,
} from '../subagentTombstoneCore';

describe('subagentTombstoneCore', () => {
  describe('getAgentTombstonePath', () => {
    it('墓碑路径为 transcript 路径 + 后缀', () => {
      expect(getAgentTombstonePath('D:/store', 't1', 'ta-2')).toBe(
        `D:/store/subagent_transcripts/t1/ta-2.transcript.md${SUBAGENT_TOMBSTONE_SUFFIX}`,
      );
    });

    it('storeDir 缺失时返回 null（不产生无名墓碑）', () => {
      expect(getAgentTombstonePath(null, 't1', 'ta-2')).toBeNull();
    });
  });

  describe('serializeTombstoneRecord / parseTombstoneRecord', () => {
    it('序列化后按行可解析回原记录', () => {
      const record: SubagentTombstoneRecord = {
        threadId: 't1',
        agentId: 'ta-3',
        stoppedAt: 1700000000000,
        reason: '已被用户关闭',
      };
      const parsed = parseTombstoneRecord(serializeTombstoneRecord(record));
      expect(parsed).toEqual(record);
    });

    it('多行追加时取首个非空行（重复停止不覆盖首次记录）', () => {
      const first = serializeTombstoneRecord({ threadId: 't', agentId: 'a', stoppedAt: 1 });
      const second = serializeTombstoneRecord({ threadId: 't', agentId: 'a', stoppedAt: 2 });
      expect(parseTombstoneRecord(`${first}${second}`)?.stoppedAt).toBe(1);
    });

    it('无 reason 时序列化不含 reason 字段', () => {
      const raw = serializeTombstoneRecord({ threadId: 't', agentId: 'a', stoppedAt: 5 });
      expect(parseTombstoneRecord(raw)).toEqual({ threadId: 't', agentId: 'a', stoppedAt: 5 });
    });

    it('空/非法内容返回 null', () => {
      expect(parseTombstoneRecord(null)).toBeNull();
      expect(parseTombstoneRecord('')).toBeNull();
      expect(parseTombstoneRecord('not json')).toBeNull();
      expect(parseTombstoneRecord('[]')).toBeNull();
    });

    it('字段类型非法的记录返回 null（脏数据不污染可见性）', () => {
      expect(parseTombstoneRecord('{"threadId":"t","agentId":"a"}')).toBeNull();
      expect(parseTombstoneRecord('{"threadId":"t","agentId":"a","stoppedAt":"x"}')).toBeNull();
      expect(parseTombstoneRecord('{"threadId":"","agentId":"a","stoppedAt":1}')).toBeNull();
      expect(parseTombstoneRecord('{"threadId":"t","agentId":"","stoppedAt":1}')).toBeNull();
    });

    it('reason 非字符串时按缺省处理', () => {
      const parsed = parseTombstoneRecord('{"threadId":"t","agentId":"a","stoppedAt":1,"reason":7}');
      expect(parsed).toEqual({ threadId: 't', agentId: 'a', stoppedAt: 1 });
    });
  });

  describe('mergeTombstonesIntoRoster', () => {
    it('墓碑独有（进程内已不可见）的代理依然出现在清单中', () => {
      const roster = mergeTombstonesIntoRoster(
        ['ta-1'],
        [{ threadId: 't', agentId: 'ta-9', stoppedAt: 10, reason: '已被用户关闭' }],
      );
      expect(roster).toEqual([
        { agentId: 'ta-1', status: 'running' },
        { agentId: 'ta-9', status: 'stopped', stoppedAt: 10, reason: '已被用户关闭' },
      ]);
    });

    it('活跃代理不被同名墓碑覆盖', () => {
      const roster = mergeTombstonesIntoRoster(
        ['ta-1'],
        [{ threadId: 't', agentId: 'ta-1', stoppedAt: 10 }],
      );
      expect(roster).toEqual([{ agentId: 'ta-1', status: 'running' }]);
    });

    it('同一 id 多条墓碑取最近一次停止', () => {
      const roster = mergeTombstonesIntoRoster(
        [],
        [
          { threadId: 't', agentId: 'a', stoppedAt: 10 },
          { threadId: 't', agentId: 'a', stoppedAt: 30, reason: 'later' },
        ],
      );
      expect(roster).toEqual([{ agentId: 'a', status: 'stopped', stoppedAt: 30, reason: 'later' }]);
    });

    it('排序：running 在前，stopped 按停止时间倒序，同时刻按 id 字典序', () => {
      const roster = mergeTombstonesIntoRoster(
        ['b-live', 'a-live'],
        [
          { threadId: 't', agentId: 'old', stoppedAt: 5 },
          { threadId: 't', agentId: 'new', stoppedAt: 99 },
          { threadId: 't', agentId: 'same-a', stoppedAt: 50 },
          { threadId: 't', agentId: 'same-b', stoppedAt: 50 },
        ],
      );
      expect(roster.map((entry) => entry.agentId)).toEqual([
        'a-live',
        'b-live',
        'new',
        'same-a',
        'same-b',
        'old',
      ]);
    });

    it('空输入返回空清单', () => {
      expect(mergeTombstonesIntoRoster([], [])).toEqual([]);
    });
  });
});

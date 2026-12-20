/** DSH 日志在 IDE 快照中的规范化与隔离边界。 */
import {
  appendDshSessionSnapshotEvent,
  deleteDshSessionSnapshotThread,
  normalizeDshSessionSnapshotFields,
  readDshSessionLog,
} from '../dshSessionSnapshot';

const titleEvent = {
  type: 'session/title',
  seq: 0,
  time: 100,
  data: { title: '真实标题', messageSeqs: [], source: { kind: 'user' } },
};

describe('DSH 会话日志快照适配', () => {
  it('旧快照缺失字段时迁移为空映射', () => {
    expect(normalizeDshSessionSnapshotFields(undefined, undefined)).toEqual({
      events: {},
      issues: {},
    });
  });

  it('通过严格校验的日志原样纳入权威事件表', () => {
    const fields = normalizeDshSessionSnapshotFields({ thread: [titleEvent] }, {});
    expect(fields.events.thread).toEqual([titleEvent]);
    expect(fields.issues).toEqual({});
  });

  it('损坏日志隔离并保留原始载荷，读取时拒绝伪装为空日志', () => {
    const corrupt = [{ ...titleEvent, seq: 1 }];
    const fields = normalizeDshSessionSnapshotFields({ thread: corrupt }, {});
    expect(fields.events).toEqual({});
    expect(fields.issues.thread?.raw).toEqual(corrupt);
    expect(fields.issues.thread?.error).toContain('does not match');
    expect(() => readDshSessionLog(fields, 'thread')).toThrow('dsh-session-log-invalid');
  });

  it('按真实日志长度续写，并在线程删除时同步移除隔离记录', () => {
    const initial = normalizeDshSessionSnapshotFields({ thread: [titleEvent] }, {});
    const appended = appendDshSessionSnapshotEvent(initial, 'thread', {
      type: 'session/title',
      time: 101,
      data: { title: '第二次命名', messageSeqs: [], source: { kind: 'user' } },
    });
    expect(appended.event.seq).toBe(1);
    expect(appended.fields.events.thread).toHaveLength(2);
    expect(initial.events.thread).toHaveLength(1);

    const withIssue = { ...appended.fields, issues: { thread: { error: 'x', raw: [] } } };
    expect(deleteDshSessionSnapshotThread(withIssue, 'thread')).toEqual({
      events: {},
      issues: {},
    });
  });
});

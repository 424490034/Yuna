/** 归档拒绝详情解析：只按 code/details 读取活动与会话数。 */
import {
  readBulkActiveSessionCount,
  readSessionArchiveActivities,
  readSessionArchiveFailure,
} from '../sessionArchiveFailure';

describe('sessionArchiveFailure', () => {
  it('从适配层错误中读取单条归档活动并过滤非法项', () => {
    const error = {
      rpcError: {
        code: 'workspace/session-active',
        details: {
          activity: [
            { kind: 'turn' },
            { kind: 'job', items: [{ id: 'job-1', label: '构建' }, { id: 'job-2' }, { bad: true }] },
            { kind: '' },
          ],
        },
      },
    };
    expect(readSessionArchiveActivities(error)).toEqual([
      { kind: 'turn' },
      { kind: 'job', items: [{ id: 'job-1', label: '构建' }, { id: 'job-2' }] },
    ]);
    expect(readSessionArchiveActivities(new Error('network'))).toBeNull();
  });

  it('批量活动拒绝只读取会话数量，其它错误返回 null', () => {
    expect(readBulkActiveSessionCount({
      code: 'workspace/sessions-active',
      details: { sessions: [{ sessionId: 's1' }, { sessionId: 's2' }] },
    })).toBe(2);
    expect(readBulkActiveSessionCount({ code: 'workspace/archive-failed' })).toBeNull();
  });

  it('读取结构化失败形状时兼容包裹与直接错误', () => {
    expect(readSessionArchiveFailure({ rpcError: { code: 'a', details: { x: 1 } } }))
      .toEqual({ code: 'a', details: { x: 1 } });
    expect(readSessionArchiveFailure({ code: 'b' })).toEqual({ code: 'b', details: undefined });
    expect(readSessionArchiveFailure(null)).toBeNull();
  });
});

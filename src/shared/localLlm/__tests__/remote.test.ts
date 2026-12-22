/**
 * 远程模型共享逻辑测试：模型 id 判断与批处理目标规范化。
 */
import {
  cleanBatchTarget,
  DEFAULT_BATCH_TARGET,
  isRemoteModelId,
  MAX_LANES,
  MAX_SESSIONS_PER_HOST,
  REMOTE_MODEL_PREFIX,
} from '../remote';

describe('remote', () => {
  it('识别远程模型 id', () => {
    expect(isRemoteModelId(`${REMOTE_MODEL_PREFIX}qwen`)).toBe(true);
    expect(isRemoteModelId('qwen')).toBe(false);
    expect(isRemoteModelId(null)).toBe(false);
  });

  it('批处理目标：缺省、去重、夹取与上限', () => {
    expect(cleanBatchTarget(null)).toEqual({ ...DEFAULT_BATCH_TARGET });
    const cleaned = cleanBatchTarget({
      hosts: [
        { kind: 'vast', rentalId: 2 },
        { kind: 'vast', rentalId: 2 },
        { kind: 'cloud' },
        { kind: 'bogus' },
      ],
      sessionsPerHost: 999,
      contextPerSession: 100,
      stopRentalsAfter: true,
    });
    expect(cleaned.hosts).toEqual([{ kind: 'vast', rentalId: 2 }, { kind: 'cloud' }]);
    expect(cleaned.contextPerSession).toBeNull();
    expect(cleaned.sessionsPerHost).toBe(Math.min(MAX_SESSIONS_PER_HOST, Math.floor(MAX_LANES / 2)));
    expect(cleaned.stopRentalsAfter).toBe(true);
    expect(cleanBatchTarget({ hosts: [] }).hosts).toEqual([{ kind: 'local' }]);
  });
});

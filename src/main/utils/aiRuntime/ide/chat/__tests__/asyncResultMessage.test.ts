// info 后台结果批量投递消息构建单测：单条保持既有模板、多条合并为一条、空批次返回 null
import { buildAsyncResultBatchMessage, type AsyncResultEntry } from '../asyncResultMessage';

/** 构造投递输入 */
function makeEntry(overrides: Partial<AsyncResultEntry>): AsyncResultEntry {
  return {
    jobId: 'job_1',
    threadId: 't1',
    type: 'bash',
    status: 'completed',
    startTime: 1,
    result: 'OUTPUT',
    ...overrides,
  };
}

describe('buildAsyncResultBatchMessage 批量投递消息', () => {
  it('空批次返回 null', () => {
    expect(buildAsyncResultBatchMessage([])).toBeNull();
  });

  it('单条：保留语义锚点并附带结果正文', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', label: 'npm test', result: 'ALL GREEN' }),
    ]);
    expect(built).not.toBeNull();
    expect(built!.kind).toBe('async-result');
    expect(built!.multiple).toBe(false);
    expect(built!.jobs).toHaveLength(1);
    expect(built!.text).toContain('job_a');
    expect(built!.text).toContain('ALL GREEN');
  });

  it('多条：合并为一条消息且逐任务分段', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', result: 'A-OUT' }),
      makeEntry({ jobId: 'job_b', label: 'build', status: 'failed', result: 'B-ERR' }),
    ]);
    expect(built).not.toBeNull();
    expect(built!.multiple).toBe(true);
    expect(built!.jobs.map((job) => job.jobId)).toEqual(['job_a', 'job_b']);
    expect(built!.text).toContain('A-OUT');
    expect(built!.text).toContain('B-ERR');
    expect(built!.text).toContain('job_b');
  });

  it('透传批次模型 id（取首条携带者）', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a' }),
      makeEntry({ jobId: 'job_b', modelId: 'm-1' }),
    ]);
    expect(built!.modelId).toBe('m-1');
  });
});

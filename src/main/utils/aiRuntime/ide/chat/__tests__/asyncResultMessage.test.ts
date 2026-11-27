// info 后台结果批量投递消息构建单测：系统事件语义信封、批量合并、代次透传
import {
  ASYNC_RESULT_ORIGIN,
  buildAsyncResultBatchMessage,
  type AsyncResultEntry,
} from '../asyncResultMessage';

/** 构造投递输入 */
function makeEntry(overrides: Partial<AsyncResultEntry>): AsyncResultEntry {
  return {
    jobId: 'job_1',
    threadId: 't1',
    type: 'bash',
    status: 'completed',
    startTime: 1,
    result: 'OUTPUT',
    epoch: 0,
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

describe('buildAsyncResultBatchMessage 投递身份（系统事件而非用户请求）', () => {
  it('单条：正文以 system-notice 信封声明非用户请求', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', result: 'ALL GREEN' }),
    ])!;
    expect(built.text).toContain('<system-notice>');
    expect(built.text).toContain('</system-notice>');
    expect(built.text).toContain('not a new user request');
    // info 结果正文在信封之后（信封声明语义，结果紧随其后）
    expect(built.text.indexOf('</system-notice>')).toBeLessThan(
      built.text.indexOf('ALL GREEN'),
    );
  });

  it('多条：同样以 system-notice 信封声明非用户请求', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', result: 'A-OUT' }),
      makeEntry({ jobId: 'job_b', result: 'B-OUT' }),
    ])!;
    expect(built.text).toContain('<system-notice>');
    expect(built.text).toContain('not a new user request');
    expect(built.text).toContain('A-OUT');
    expect(built.text).toContain('B-OUT');
  });

  it('投递身份标记为 system-notice（落库 meta 与渲染层标注共用）', () => {
    const built = buildAsyncResultBatchMessage([makeEntry({ jobId: 'job_a' })])!;
    expect(built.origin).toBe(ASYNC_RESULT_ORIGIN);
    expect(ASYNC_RESULT_ORIGIN).toBe('system-notice');
  });

  it('透传批次所属对话代次（派发前二次校验用）', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', epoch: 7 }),
    ])!;
    expect(built.epoch).toBe(7);
  });

  it('信封与结果正文分离：text = 信封 + 正文，notice 仅为信封', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', result: 'ALL GREEN' }),
    ])!;
    // info notice 只含系统事件框架，不含结果正文（渲染层据此从正文剥离前缀）
    expect(built.notice).toContain('<system-notice>');
    expect(built.notice).not.toContain('ALL GREEN');
    // info 模型输入 = 信封 + 换行 + 结果正文
    expect(built.text).toBe(`${built.notice}\n\nALL GREEN`);
  });

  it('多条：notice 为批量信封，text 追加逐任务分段正文', () => {
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_a', result: 'A-OUT' }),
      makeEntry({ jobId: 'job_b', result: 'B-OUT' }),
    ])!;
    expect(built.notice).toContain('2 background jobs');
    expect(built.notice).not.toContain('A-OUT');
    expect(built.text).toContain('A-OUT');
    expect(built.text).toContain('B-OUT');
  });
});

describe('后台结果正文裁剪（超 12k 内联上限）', () => {
  it('超长结果保留头部/尾部预览并附 artifact 指针', () => {
    const longResult = `${'H'.repeat(12_500)}TAIL-MARK local://42.log`;
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_big', result: longResult }),
    ])!;
    expect(built.text).toContain('[输出已截断');
    expect(built.text).toContain('Full output: local://42.log');
    expect(built.text).toContain('TAIL-MARK');
    // info 投递正文有界：信封 + 4k 头 + 1k 尾 + 指针
    expect(built.text.length).toBeLessThan(6_500);
  });

  it('未超上限的结果原样投递', () => {
    const result = 'X'.repeat(12_000);
    const built = buildAsyncResultBatchMessage([
      makeEntry({ jobId: 'job_fit', result }),
    ])!;
    expect(built.text).toContain(result);
    expect(built.text).not.toContain('[输出已截断');
  });
});

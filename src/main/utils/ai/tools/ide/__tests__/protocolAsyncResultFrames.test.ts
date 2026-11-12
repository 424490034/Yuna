// info 后台作业结果帧协议测试：async-result 字段最小校验与白名单工具名

import {
  IDE_TOOL_NAMES,
  isIdeToolName,
  isWorkerToMainFrame,
  type IdeAsyncResultFrame,
} from '../protocol';

/** 构造一帧合法 async-result 帧 */
function makeFrame(): IdeAsyncResultFrame {
  return {
    type: 'async-result',
    sessionKey: 's1',
    job: {
      id: 'job-1',
      type: 'eval',
      status: 'completed',
      startTime: 100,
      label: 'cell',
    },
    text: '输出结果',
  };
}

describe('IDE 工具白名单 eval', () => {
  it('eval 加入白名单并可判定', () => {
    expect(IDE_TOOL_NAMES).toContain('eval');
    expect(isIdeToolName('eval')).toBe(true);
  });
});

describe('async-result 帧校验', () => {
  it('合法帧通过', () => {
    expect(isWorkerToMainFrame(makeFrame())).toBe(true);
  });

  it('可选字段缺省仍合法', () => {
    const frame = makeFrame();
    frame.job = { id: 'job-2', type: 'eval', status: 'failed' };
    expect(isWorkerToMainFrame(frame)).toBe(true);
  });

  it('缺 sessionKey 或 text 拒绝', () => {
    expect(isWorkerToMainFrame({ ...makeFrame(), sessionKey: undefined })).toBe(false);
    expect(isWorkerToMainFrame({ ...makeFrame(), text: undefined })).toBe(false);
  });

  it('job 缺失必需字段拒绝', () => {
    const frame = makeFrame();
    expect(isWorkerToMainFrame({ ...frame, job: undefined })).toBe(false);
    expect(isWorkerToMainFrame({ ...frame, job: { type: 'eval', status: 'completed' } })).toBe(false);
    expect(isWorkerToMainFrame({ ...frame, job: { id: 'job-1', status: 'completed' } })).toBe(false);
    expect(isWorkerToMainFrame({ ...frame, job: { id: 'job-1', type: 'eval' } })).toBe(false);
  });

  it('可选字段类型不符拒绝', () => {
    const frame = makeFrame();
    expect(isWorkerToMainFrame({ ...frame, job: { ...frame.job, startTime: '100' } })).toBe(false);
    expect(isWorkerToMainFrame({ ...frame, job: { ...frame.job, label: 1 } })).toBe(false);
  });
});

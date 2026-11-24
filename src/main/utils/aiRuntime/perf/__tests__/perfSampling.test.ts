/**
 * 采样封装测试：成功写入、错误不写入、慢请求阈值触发、写入异常不影响主流程。
 */

import { getPerfWatchdog, resetPerfWatchdog } from '../perfWatchdogRuntime';
import { recordPerfDuration, samplePerfAsync, samplePerfSync } from '../perfSampling';
import * as runtime from '../perfWatchdogRuntime';

describe('samplePerfSync / samplePerfAsync 成功写入', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  afterEach(() => {
    resetPerfWatchdog();
  });

  it('同步任务成功后写入 index 样本并返回原结果', () => {
    expect(samplePerfSync('index', () => ['a.ts'])).toEqual(['a.ts']);
    expect(getPerfWatchdog().getSampleCount('index')).toBe(1);
  });

  it('异步任务成功后写入 rpc/lsp 样本并返回原结果', async () => {
    await expect(samplePerfAsync('rpc', async () => 42)).resolves.toBe(42);
    await expect(samplePerfAsync('lsp', async () => 'ok')).resolves.toBe('ok');
    expect(getPerfWatchdog().getSampleCount('rpc')).toBe(1);
    expect(getPerfWatchdog().getSampleCount('lsp')).toBe(1);
  });
});

describe('任务异常不写入样本', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  afterEach(() => {
    resetPerfWatchdog();
  });

  it('同步任务抛错时原样上抛且不写样本', () => {
    expect(() =>
      samplePerfSync('index', () => {
        throw new Error('index boom');
      }),
    ).toThrow('index boom');
    expect(getPerfWatchdog().getSampleCount('index')).toBe(0);
  });

  it('异步任务抛错时原样上抛且不写样本', async () => {
    await expect(
      samplePerfAsync('lsp', async () => {
        throw new Error('lsp timeout');
      }),
    ).rejects.toThrow('lsp timeout');
    expect(getPerfWatchdog().getSampleCount('lsp')).toBe(0);
  });
});

describe('慢请求阈值', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  afterEach(() => {
    resetPerfWatchdog();
  });

  it('慢 RPC 样本超过默认阈值标记超限', () => {
    const evaluation = recordPerfDuration('rpc', 500);
    expect(evaluation?.exceeded).toBe(true);
    expect(evaluation?.observed).toBe(500);
    expect(getPerfWatchdog().getSampleCount('rpc')).toBe(1);
  });

  it('慢索引样本超过默认阈值标记超限', () => {
    const evaluation = recordPerfDuration('index', 2_000);
    expect(evaluation?.exceeded).toBe(true);
    expect(evaluation?.metric).toBe('index');
  });
});

describe('采样自身异常隔离', () => {
  beforeEach(() => {
    resetPerfWatchdog();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetPerfWatchdog();
  });

  it('写入样本抛错时不影响任务结果', () => {
    jest.spyOn(runtime, 'recordPerfSample').mockImplementation(() => {
      throw new Error('record boom');
    });
    expect(samplePerfSync('rpc', () => 'done')).toBe('done');
    expect(recordPerfDuration('rpc', 10)).toBeNull();
  });

  it('写入样本抛错时异步任务仍正常返回', async () => {
    jest.spyOn(runtime, 'recordPerfSample').mockImplementation(() => {
      throw new Error('record boom');
    });
    await expect(samplePerfAsync('rpc', async () => 'done')).resolves.toBe('done');
  });
});

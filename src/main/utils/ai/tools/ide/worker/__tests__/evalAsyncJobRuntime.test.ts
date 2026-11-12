// info eval 后台作业运行时测试：会话级管理器懒创建、结算帧回推与会话释放
// info 上游作业管理器不在主仓依赖树内，以虚拟模块替身捕获 sink

import type { AsyncJobDeliverySink } from '@oh-my-pi/pi-coding-agent/async';

import type { IdeToolWorkerToMainFrame } from '../../protocol';
import {
  createEvalAsyncJobRuntime,
  createEvalSessionShim,
} from '../evalAsyncJobRuntime';

/** 管理器替身记录（ownerId + sink + 释放次数） */
interface ManagerMockRecord {
  /** 归属标识 */
  ownerId: string;
  /** 结算投递 sink */
  sink: AsyncJobDeliverySink;
  /** 释放调用次数 */
  disposed: number;
}

/** 全部管理器替身记录（每次构造 push 一条） */
const mockManagerRecords: ManagerMockRecord[] = [];

jest.mock(
  '@oh-my-pi/pi-coding-agent/async',
  () => ({
    AsyncJobManager: class {
      registerDeliverySink(ownerId: string, sink: AsyncJobDeliverySink) {
        mockManagerRecords.push({ ownerId, sink, disposed: 0 });
        return () => undefined;
      }
      async dispose() {
        const record = mockManagerRecords.at(-1);
        if (record) record.disposed += 1;
        return true;
      }
    },
  }),
  { virtual: true },
);

beforeEach(() => {
  mockManagerRecords.length = 0;
});

describe('eval 后台作业运行时', () => {
  it('同一会话复用管理器并按会话键注册 sink', () => {
    const runtime = createEvalAsyncJobRuntime(() => undefined);
    const first = runtime.getManager('s1');
    const second = runtime.getManager('s1');
    expect(second).toBe(first);
    expect(mockManagerRecords).toHaveLength(1);
    expect(mockManagerRecords[0].ownerId).toBe('s1');
  });

  it('结算 sink 回推 async-result 帧', () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createEvalAsyncJobRuntime((frame) => frames.push(frame));
    runtime.getManager('s1');
    mockManagerRecords[0].sink('job-1', '结果正文', {
      id: 'job-1',
      type: 'eval',
      status: 'completed',
      startTime: 123,
      label: 'cell',
    });
    expect(frames).toEqual([
      {
        type: 'async-result',
        sessionKey: 's1',
        job: {
          id: 'job-1',
          type: 'eval',
          status: 'completed',
          startTime: 123,
          label: 'cell',
        },
        text: '结果正文',
      },
    ]);
  });

  it('作业快照缺失时按运行时默认值回推', () => {
    const frames: IdeToolWorkerToMainFrame[] = [];
    const runtime = createEvalAsyncJobRuntime((frame) => frames.push(frame));
    runtime.getManager('s1');
    mockManagerRecords[0].sink('job-2', '无快照结果');
    expect(frames[0]).toMatchObject({
      type: 'async-result',
      sessionKey: 's1',
      job: { id: 'job-2', type: 'eval', status: 'completed' },
      text: '无快照结果',
    });
  });

  it('释放会话关停管理器并可重新创建', () => {
    const runtime = createEvalAsyncJobRuntime(() => undefined);
    runtime.getManager('s1');
    runtime.release('s1');
    expect(mockManagerRecords[0].disposed).toBe(1);
    runtime.getManager('s1');
    expect(mockManagerRecords).toHaveLength(2);
  });

  it('会话 shim 的作业管理器与三个标识均指向会话键', () => {
    const runtime = createEvalAsyncJobRuntime(() => undefined);
    const shim = createEvalSessionShim('s9', runtime);
    expect(shim.getAgentId()).toBe('s9');
    expect(shim.getEvalSessionId()).toBe('s9');
    expect(shim.getEvalKernelOwnerId()).toBe('s9');
    expect(mockManagerRecords[0].ownerId).toBe('s9');
  });
});


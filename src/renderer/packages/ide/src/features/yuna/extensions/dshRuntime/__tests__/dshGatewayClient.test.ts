/**
 * @jest-environment jsdom
 */
/**
 * dshGatewayClient 用例：载体失败/远端失败分类与 RemoteSnapshotStream 基线+增量消费语义。
 */
import { DshRemoteError } from '../dshRemoteError';
import {
  DshRemoteSnapshotStream,
  DshRemoteStreamCarrierError,
  carrierFailure,
  cancelledFailure,
  isRemoteFailure,
  isRemoteStreamCarrierFailure,
  type DshGatewayStreamItem,
} from '../dshGatewayClient';

/** 探针帧类型 */
interface ProbeFrame {
  readonly type?: string;
  readonly v: number;
}

/** 快照帧类型 */
type ProbeSnapshot = ProbeFrame & { readonly type: 'snapshot' };

/** 探针快照判别 */
function isProbeSnapshot(frame: ProbeFrame): frame is ProbeSnapshot {
  return frame.type === 'snapshot';
}

/** 构造按给定帧序列产出的流（每帧带 generation 与 accept 追踪） */
function streamOf<F>(frames: readonly { generation: number; value: F }[]): {
  stream: AsyncIterable<DshGatewayStreamItem<F>>;
  accepted: number[];
} {
  const accepted: number[] = [];
  let index = 0;
  const stream: AsyncIterable<DshGatewayStreamItem<F>> = {
    [Symbol.asyncIterator]() {
      return {
        async next() {
          const frame = frames[index];
          if (frame === undefined) return { done: true as const, value: undefined };
          index += 1;
          return {
            done: false as const,
            value: {
              generation: frame.generation,
              value: frame.value,
              accept: () => {
                accepted.push(frame.generation);
              },
            },
          };
        },
      };
    },
  };
  return { stream, accepted };
}

/** 等待消费微任务落定 */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('gateway client 错误分类', () => {
  it('RemoteStreamCarrierError 带 gateway/carrier-lost 码并可按码识别', () => {
    const error = new DshRemoteStreamCarrierError('lost');
    expect(error.name).toBe('RemoteStreamCarrierError');
    expect(error.code).toBe('gateway/carrier-lost');
    expect(isRemoteStreamCarrierFailure(error)).toBe(true);
    expect(isRemoteStreamCarrierFailure(new Error('x'))).toBe(false);
  });

  it('isRemoteFailure 只认远端错误；carrierFailure/cancelledFailure 返回失败应答', () => {
    expect(isRemoteFailure(new DshRemoteError('gateway/internal', 'boom'))).toBe(true);
    expect(isRemoteFailure(new Error('boom'))).toBe(false);
    expect(carrierFailure('a/b', new Error('down'))).toMatchObject({
      ok: false,
      error: { code: 'gateway/internal', message: expect.stringContaining('a/b failed: down') },
    });
    expect(cancelledFailure('a/b', new Error('abort'))).toMatchObject({
      ok: false,
      error: { code: 'gateway/cancelled' },
    });
  });
});

describe('RemoteSnapshotStream', () => {
  it('每代际接受一条开场快照并应用后续增量', async () => {
    const { stream, accepted } = streamOf<ProbeFrame>([
      { generation: 1, value: { type: 'snapshot', v: 1 } },
      { generation: 1, value: { type: 'delta', v: 2 } },
      { generation: 1, value: { type: 'delta', v: 3 } },
    ]);
    const replaced: ProbeSnapshot[] = [];
    const updated: ProbeFrame[] = [];
    const control = new DshRemoteSnapshotStream<ProbeSnapshot, ProbeFrame>(stream, {
      name: 'probe',
      isSnapshot: isProbeSnapshot,
      replace: (snapshot) => replaced.push(snapshot),
      update: (delta) => updated.push(delta),
      failed: () => undefined,
    });
    control.start();
    await flush();
    expect(replaced).toEqual([{ type: 'snapshot', v: 1 }]);
    expect(updated).toEqual([{ type: 'delta', v: 2 }, { type: 'delta', v: 3 }]);
    expect(accepted).toEqual([1]);
  });

  it('开场快照前出现增量时以失败上报', async () => {
    const { stream } = streamOf<ProbeFrame>([{ generation: 1, value: { type: 'delta', v: 1 } }]);
    const failed: unknown[] = [];
    const control = new DshRemoteSnapshotStream<ProbeSnapshot, ProbeFrame>(stream, {
      name: 'probe',
      isSnapshot: isProbeSnapshot,
      replace: () => undefined,
      update: () => undefined,
      failed: (error) => failed.push(error),
    });
    control.start();
    await flush();
    expect(failed).toHaveLength(1);
    expect(String(failed[0])).toContain('update before its opening snapshot');
  });

  it('同一代际出现第二条开场快照时以失败上报', async () => {
    const { stream } = streamOf<ProbeFrame>([
      { generation: 1, value: { type: 'snapshot', v: 1 } },
      { generation: 1, value: { type: 'snapshot', v: 2 } },
    ]);
    const failed: unknown[] = [];
    const control = new DshRemoteSnapshotStream<ProbeSnapshot, ProbeFrame>(stream, {
      name: 'probe',
      isSnapshot: isProbeSnapshot,
      replace: () => undefined,
      update: () => undefined,
      failed: (error) => failed.push(error),
    });
    control.start();
    await flush();
    expect(failed).toHaveLength(1);
    expect(String(failed[0])).toContain('more than one opening snapshot');
  });
});

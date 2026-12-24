/**
 * 保存参与者链单测：顺序执行、ordinal 排序、异常隔离、超时熔断与取消语义。
 */

import {
  runSaveParticipantChain,
  SAVE_PARTICIPANT_TIMEOUT_MS,
  type SaveParticipantLike,
  type SaveParticipantProgress,
  type SaveParticipantToken,
} from '../../../../../../agent-chat/src/utils/saveParticipantChain';

/** 静默进度上报 */
const noopProgress: SaveParticipantProgress = { report: () => undefined };

/** 未取消令牌 */
const activeToken: SaveParticipantToken = { isCancellationRequested: false };

/** 已取消令牌 */
const cancelledToken: SaveParticipantToken = { isCancellationRequested: true };

/** 构造参与者（记录调用并执行自定义逻辑） */
function makeParticipant(
  name: string,
  log: string[],
  run?: () => Promise<void>,
  ordinal?: number
): SaveParticipantLike<{ id: string }, { reason: number }> {
  return {
    ...(ordinal !== undefined ? { ordinal } : {}),
    async participate() {
      log.push(`start:${name}`);
      await run?.();
      log.push(`end:${name}`);
    },
  };
}

/** 永不完成的参与者 */
const neverResolves = (): Promise<void> => new Promise<void>(() => undefined);

describe('runSaveParticipantChain', () => {
  it('无参与者时直接完成（不启动熔断定时器）', async () => {
    const result = await runSaveParticipantChain({
      participants: [],
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
      timeoutMs: 10,
    });
    expect(result).toEqual({ completed: 0, errors: 0, timedOut: false, cancelled: false });
  });

  it('按登记顺序串行执行（前一个完成才进入下一个）', async () => {
    const log: string[] = [];
    const participants = [
      makeParticipant('a', log, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }),
      makeParticipant('b', log),
      makeParticipant('c', log),
    ];
    const result = await runSaveParticipantChain({
      participants,
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
    });
    expect(log).toEqual(['start:a', 'end:a', 'start:b', 'end:b', 'start:c', 'end:c']);
    expect(result.completed).toBe(3);
  });

  it('按 ordinal 升序执行（缺省 0）', async () => {
    const log: string[] = [];
    const participants = [
      makeParticipant('late', log, undefined, 10),
      makeParticipant('early', log, undefined, -5),
      makeParticipant('normal', log),
    ];
    await runSaveParticipantChain({
      participants,
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
    });
    expect(log.filter((item) => item.startsWith('start:'))).toEqual([
      'start:early',
      'start:normal',
      'start:late',
    ]);
  });

  it('单个参与者异常被隔离，后续参与者继续执行', async () => {
    const log: string[] = [];
    const seenErrors: unknown[] = [];
    const participants = [
      makeParticipant('bad', log, async () => {
        throw new Error('boom');
      }),
      makeParticipant('good', log),
    ];
    const result = await runSaveParticipantChain({
      participants,
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
      reportError: (error) => seenErrors.push(error),
    });
    expect(result.completed).toBe(1);
    expect(result.errors).toBe(1);
    expect(seenErrors).toHaveLength(1);
    expect((seenErrors[0] as Error).message).toBe('boom');
    expect(log).toContain('end:good');
  });

  it('外部令牌已取消时不执行任何参与者', async () => {
    const log: string[] = [];
    const result = await runSaveParticipantChain({
      participants: [makeParticipant('a', log)],
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: cancelledToken,
    });
    expect(log).toEqual([]);
    expect(result.cancelled).toBe(true);
    expect(result.completed).toBe(0);
  });

  it('单个参与者挂起时按熔断时长停止等待并继续保存', async () => {
    const log: string[] = [];
    const result = await runSaveParticipantChain({
      participants: [makeParticipant('hang', log, neverResolves), makeParticipant('next', log)],
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
      timeoutMs: 20,
    });
    expect(result.timedOut).toBe(true);
    expect(result.cancelled).toBe(true);
    expect(result.completed).toBe(0);
    expect(log).toEqual(['start:hang']);
  });

  it('第一个参与者耗时超过熔断时后续参与者被跳过', async () => {
    const log: string[] = [];
    const result = await runSaveParticipantChain({
      participants: [
        makeParticipant('slow', log, () => new Promise<void>((resolve) => setTimeout(resolve, 40))),
        makeParticipant('after', log),
      ],
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
      timeoutMs: 10,
    });
    expect(result.timedOut).toBe(true);
    expect(log).not.toContain('start:after');
  });

  it('熔断后传给参与者的令牌置位取消', async () => {
    // 捕获参与者拿到的令牌（熔断后应已取消）
    let capturedToken: SaveParticipantToken | null = null;
    const participant: SaveParticipantLike<{ id: string }, { reason: number }> = {
      participate: (_model, _context, _progress, token) => {
        capturedToken = token;
        return neverResolves();
      },
    };
    const result = await runSaveParticipantChain({
      participants: [participant],
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
      timeoutMs: 10,
    });
    expect(result.timedOut).toBe(true);
    expect(capturedToken).not.toBeNull();
    expect((capturedToken as SaveParticipantToken | null)?.isCancellationRequested).toBe(true);
  });

  it('透传模型、上下文与进度上报', async () => {
    const model = { id: 'doc' };
    const context = { reason: 2 };
    const reports: Array<{ message?: string }> = [];
    let seenModel: { id: string } | null = null;
    let seenContext: { reason: number } | null = null;
    const participant: SaveParticipantLike<{ id: string }, { reason: number }> = {
      async participate(m, c, progress) {
        seenModel = m;
        seenContext = c;
        progress.report({ message: 'running' });
      },
    };
    await runSaveParticipantChain({
      participants: [participant],
      model,
      context,
      progress: { report: (value) => reports.push(value) },
      token: activeToken,
    });
    expect(seenModel).toBe(model);
    expect(seenContext).toBe(context);
    expect(reports).toEqual([{ message: 'running' }]);
  });

  it('默认熔断参数与官方 onWillSave 参与链同口径（1500ms）', () => {
    expect(SAVE_PARTICIPANT_TIMEOUT_MS).toBe(1500);
  });

  it('参与者全部抛错时逐个隔离并全部计数', async () => {
    const log: string[] = [];
    const errors: unknown[] = [];
    const failing = (name: string): SaveParticipantLike<{ id: string }, { reason: number }> =>
      makeParticipant(name, log, async () => {
        throw new Error(name);
      });
    const result = await runSaveParticipantChain({
      participants: [failing('x'), failing('y')],
      model: { id: 'm' },
      context: { reason: 1 },
      progress: noopProgress,
      token: activeToken,
      reportError: (error) => errors.push(error),
    });
    expect(result.errors).toBe(2);
    expect(result.completed).toBe(0);
    expect(errors).toHaveLength(2);
  });
});

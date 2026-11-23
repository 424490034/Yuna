/**
 * 语音转写调度器单测：最终优先、有界预览队列、同键取消与中止。
 *
 * @jest-environment node
 */

import {
  createVoiceTranscriptionScheduler,
  VoiceTranscriptionQueueError,
} from '../voiceTranscriptionScheduler';

/** 可手动放行的阻塞任务 */
function createGate(): {
  task: () => Promise<string>;
  release: () => void;
} {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    task: async () => {
      await gate;
      return 'done';
    },
    release,
  };
}

describe('语音转写调度器', () => {
  it('最终转写先于预览出队', async () => {
    const scheduler = createVoiceTranscriptionScheduler({ maxConcurrent: 1 });
    const order: string[] = [];
    const blocker = createGate();
    const running = scheduler.run({ priority: 'final' }, async () => {
      order.push('running');
      return blocker.task();
    });
    const preview = scheduler.run({ priority: 'preview' }, async () => {
      order.push('preview');
      return 'preview';
    });
    const finalTask = scheduler.run({ priority: 'final' }, async () => {
      order.push('final');
      return 'final';
    });

    await Promise.resolve();
    expect(order).toEqual(['running']);
    blocker.release();
    await Promise.all([running, preview, finalTask]);
    expect(order).toEqual(['running', 'final', 'preview']);
  });

  it('预览排队超过上限直接拒绝', async () => {
    const scheduler = createVoiceTranscriptionScheduler({
      maxConcurrent: 1,
      maxQueuedPreviews: 1,
    });
    const blocker = createGate();
    const running = scheduler.run({ priority: 'final' }, blocker.task);
    const preview = scheduler.run({ priority: 'preview' }, async () => 'p1');
    await expect(
      scheduler.run({ priority: 'preview' }, async () => 'p2'),
    ).rejects.toMatchObject({ code: 'queue-full' });

    blocker.release();
    await Promise.all([running, preview]);
  });

  it('同会话新预览取消尚未开始的旧预览', async () => {
    const scheduler = createVoiceTranscriptionScheduler({ maxConcurrent: 1 });
    const blocker = createGate();
    const running = scheduler.run({ priority: 'final' }, blocker.task);
    const first = scheduler.run(
      { priority: 'preview', key: 'session-1' },
      async () => 'old',
    );
    const firstOutcome = first.catch((error: unknown) => error);
    const second = scheduler.run(
      { priority: 'preview', key: 'session-1' },
      async () => 'new',
    );

    blocker.release();
    const error = await firstOutcome;
    expect(error).toBeInstanceOf(VoiceTranscriptionQueueError);
    expect((error as VoiceTranscriptionQueueError).code).toBe('cancelled');
    await expect(second).resolves.toBe('new');
    await running;
  });

  it('排队期间中止信号会移除任务', async () => {
    const scheduler = createVoiceTranscriptionScheduler({ maxConcurrent: 1 });
    const blocker = createGate();
    const running = scheduler.run({ priority: 'final' }, blocker.task);
    const controller = new AbortController();
    const queued = scheduler.run(
      { priority: 'preview', signal: controller.signal },
      async () => 'never',
    );
    const outcome = queued.catch((error: unknown) => error);
    controller.abort();

    const error = await outcome;
    expect((error as VoiceTranscriptionQueueError).code).toBe('aborted');
    expect(scheduler.pending()).toEqual({ final: 0, preview: 0, active: 1 });
    blocker.release();
    await running;
  });
});

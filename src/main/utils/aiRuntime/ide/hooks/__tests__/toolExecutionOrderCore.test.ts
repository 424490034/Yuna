// info 工具有序阶段单测：准备/提交各自按调用顺序串行，失败不阻塞后续独立调用
import { createOrderedToolStages } from '../toolExecutionOrderCore';

/** 等待一轮事件循环 */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('createOrderedToolStages', () => {
  it('准备阶段严格按调用顺序串行', async () => {
    const stages = createOrderedToolStages();
    /** 阶段执行事件顺序 */
    const events: string[] = [];
    const first = stages.prepare(async () => {
      events.push('prepare-1-start');
      await tick();
      events.push('prepare-1-end');
      return 1;
    });
    const second = stages.prepare(async () => {
      events.push('prepare-2-start');
      events.push('prepare-2-end');
      return 2;
    });
    await expect(Promise.all([first, second])).resolves.toEqual([1, 2]);
    expect(events).toEqual([
      'prepare-1-start',
      'prepare-1-end',
      'prepare-2-start',
      'prepare-2-end',
    ]);
  });

  it('准备阶段失败不阻塞后续准备调用', async () => {
    const stages = createOrderedToolStages();
    const failed = stages.prepare(async () => {
      throw new Error('blocked');
    });
    const next = stages.prepare(async () => 'ok');
    await expect(failed).rejects.toThrow('blocked');
    await expect(next).resolves.toBe('ok');
  });

  it('提交阶段按调用顺序串行，不因前一个等待而越序', async () => {
    const stages = createOrderedToolStages();
    /** 提交阶段执行事件顺序 */
    const events: string[] = [];
    /** 放行第一个提交 */
    let releaseFirst: () => void = () => {};
    const first = stages.commit(async () => {
      events.push('commit-1-start');
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      events.push('commit-1-end');
    });
    const second = stages.commit(async () => {
      events.push('commit-2-start');
      events.push('commit-2-end');
    });
    await tick();
    expect(events).toEqual(['commit-1-start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(events).toEqual([
      'commit-1-start',
      'commit-1-end',
      'commit-2-start',
      'commit-2-end',
    ]);
  });

  it('准备链与提交链互不阻塞', async () => {
    const stages = createOrderedToolStages();
    /** 放行准备阶段 */
    let releasePrepare: () => void = () => {};
    const prepare = stages.prepare(async () => {
      await new Promise<void>((resolve) => {
        releasePrepare = resolve;
      });
      return 'prepared';
    });
    const commit = stages.commit(async () => 'committed');
    await expect(commit).resolves.toBe('committed');
    releasePrepare();
    await expect(prepare).resolves.toBe('prepared');
  });
});

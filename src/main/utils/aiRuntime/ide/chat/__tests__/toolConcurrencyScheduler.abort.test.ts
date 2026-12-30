// info 调度器取消测试：排队期间取消不执行、不泄漏槽位，已取消调用立即拒绝
import { createIdeConcurrencyScheduler } from '../toolConcurrencyScheduler';

/** 等待一轮微任务 */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** 取包装后工具的执行函数（接受 AI SDK 的第二个选项参数） */
function executorOf(tool: unknown): (
  input: unknown,
  options?: unknown,
) => Promise<unknown> {
  return (tool as {
    execute: (input: unknown, options?: unknown) => Promise<unknown>;
  }).execute;
}

describe('调度器取消感知', () => {
  it('等待更早冲突调用时取消，立即拒绝且不再执行工具', async () => {
    const started: string[] = [];
    let releaseFirst: () => void = () => {};
    const { wrapTool } = createIdeConcurrencyScheduler();
    const write = executorOf(wrapTool('write_file', {
      execute: (input: { relPath: string }) => {
        started.push(input.relPath);
        if (input.relPath === 'a.ts') {
          return new Promise<string>((resolve) => {
            releaseFirst = () => resolve('first-done');
          });
        }
        return Promise.resolve('second-done');
      },
    }));
    const first = write({ relPath: 'a.ts' });
    const controller = new AbortController();
    const second = write({ relPath: 'a.ts' }, { abortSignal: controller.signal });
    await tick();
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    expect(started).toEqual(['a.ts']);
    releaseFirst();
    await expect(first).resolves.toBe('first-done');
    expect(started).toEqual(['a.ts']);
  });

  it('等待并发槽位时取消会立即拒绝，且不会吞掉下一个等待者的槽位', async () => {
    /** 执行事件顺序 */
    const events: string[] = [];
    /** 放行第一个任务 */
    let releaseFirst: () => void = () => {};
    const { wrapTool } = createIdeConcurrencyScheduler({ maxSharedConcurrency: 1 });
    const read = executorOf(wrapTool('read_file', {
      execute: (input: { id: string }) => {
        events.push(`run:${input.id}`);
        if (input.id === 'first') {
          return new Promise<string>((resolve) => {
            releaseFirst = () => resolve('first');
          });
        }
        return Promise.resolve(input.id);
      },
    }));
    const first = read({ id: 'first' });
    await tick();
    const controller = new AbortController();
    const second = read({ id: 'second' }, { abortSignal: controller.signal });
    const third = read({ id: 'third' });
    await tick();
    controller.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    releaseFirst();
    await expect(first).resolves.toBe('first');
    await expect(third).resolves.toBe('third');
    expect(events).toEqual(['run:first', 'run:third']);
  });

  it('已提前取消的信号不会执行工具', async () => {
    const execute = jest.fn(async () => 'never');
    const { wrapTool } = createIdeConcurrencyScheduler();
    const tool = executorOf(wrapTool('read_file', { execute }));
    const controller = new AbortController();
    controller.abort();
    await expect(tool({}, { abortSignal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
    await tick();
    expect(execute).not.toHaveBeenCalled();
  });
});

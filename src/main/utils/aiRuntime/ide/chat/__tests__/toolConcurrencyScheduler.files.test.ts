// info 调度器文件键测试：按真实入参推断文件键，读写按重叠收窄，未知回退保守串行
import path from 'node:path';
import { createIdeConcurrencyScheduler } from '../toolConcurrencyScheduler';

/** 等一轮微任务，让并发执行体真正开始 */
const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** 构造带并发峰值统计的执行体 */
function overlapProbe(): {
  execute: () => Promise<string>;
  peak: () => number;
} {
  let running = 0;
  let max = 0;
  return {
    execute: async (): Promise<string> => {
      running += 1;
      max = Math.max(max, running);
      await tick();
      running -= 1;
      return 'ok';
    },
    peak: () => max,
  };
}

/** 取包装后工具的执行函数 */
function executorOf(tool: unknown): (input: unknown) => Promise<unknown> {
  return (tool as { execute: (input: unknown) => Promise<unknown> }).execute;
}

describe('文件键推断与并发收窄', () => {
  it('同一写工具的不同文件可并行', async () => {
    const probe = overlapProbe();
    const { wrapTool } = createIdeConcurrencyScheduler();
    const write = executorOf(wrapTool('write_file', {
      execute: async (input: { relPath: string }) => `${input.relPath}:${await probe.execute()}`,
    }));
    await Promise.all([write({ relPath: 'a.ts' }), write({ relPath: 'b.ts' })]);
    expect(probe.peak()).toBe(2);
  });

  it('同一文件写入串行', async () => {
    const probe = overlapProbe();
    const { wrapTool } = createIdeConcurrencyScheduler();
    const write = executorOf(wrapTool('write_file', {
      execute: async (input: { relPath: string }) => `${input.relPath}:${await probe.execute()}`,
    }));
    await Promise.all([write({ relPath: 'a.ts' }), write({ relPath: 'a.ts' })]);
    expect(probe.peak()).toBe(1);
  });

  it('相对路径与绝对路径命中同一文件时串行', async () => {
    const probe = overlapProbe();
    const root = path.resolve('workspace-relative-check');
    const absolute = path.join(root, 'src', 'a.ts');
    const { wrapTool } = createIdeConcurrencyScheduler({ workspaceRoot: root });
    const write = executorOf(wrapTool('write_file', {
      execute: async (input: { relPath?: string; path?: string }) => {
        await probe.execute();
        return input.relPath ?? input.path ?? '';
      },
    }));
    await Promise.all([
      write({ relPath: 'src/a.ts' }),
      write({ path: absolute }),
    ]);
    expect(probe.peak()).toBe(1);
  });

  it('仅大小写不同的同一本地文件也串行', async () => {
    const probe = overlapProbe();
    const { wrapTool } = createIdeConcurrencyScheduler();
    const write = executorOf(wrapTool('write_file', {
      execute: async () => probe.execute(),
    }));
    await Promise.all([
      write({ relPath: 'src/Alpha.ts' }),
      write({ relPath: 'src/alpha.ts' }),
    ]);
    expect(probe.peak()).toBe(1);
  });

  it('读与不同文件写重叠，与同文件写串行', async () => {
    let writeStarted = false;
    let releaseWrite: () => void = () => {};
    const readStarts: string[] = [];
    const { wrapTool } = createIdeConcurrencyScheduler();
    const write = executorOf(wrapTool('write_file', {
      execute: (input: { relPath: string }) => new Promise<string>((resolve) => {
        writeStarted = true;
        releaseWrite = () => resolve(`written:${input.relPath}`);
      }),
    }));
    const read = executorOf(wrapTool('read_file', {
      execute: async (input: { path: string }) => {
        readStarts.push(input.path);
        return `read:${input.path}`;
      },
    }));
    const pendingWrite = write({ relPath: 'b.ts' });
    await tick();
    expect(writeStarted).toBe(true);
    await read({ path: 'a.ts' });
    expect(readStarts).toEqual(['a.ts']);
    const sameFileRead = read({ path: 'b.ts' });
    await tick();
    expect(readStarts).toEqual(['a.ts']);
    releaseWrite();
    await Promise.all([pendingWrite, sameFileRead]);
    expect(readStarts).toEqual(['a.ts', 'b.ts']);
  });

  it('补丁覆盖多文件时，与其中任一文件的写入互斥', async () => {
    const probe = overlapProbe();
    const { wrapTool } = createIdeConcurrencyScheduler();
    const patch = executorOf(wrapTool('apply_patch', {
      execute: async () => probe.execute(),
    }));
    const write = executorOf(wrapTool('write_file', {
      execute: async () => probe.execute(),
    }));
    const input = {
      input: '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-a\n+b\n*** End Patch',
    };
    await Promise.all([patch(input), write({ relPath: 'src/a.ts' })]);
    expect(probe.peak()).toBe(1);
    await Promise.all([patch(input), write({ relPath: 'src/c.ts' })]);
    expect(probe.peak()).toBe(2);
  });

  it('函数型 effect 可按调用参数切换读写，非法结果按独占', async () => {
    const readProbe = overlapProbe();
    const execProbe = overlapProbe();
    const { wrapTool } = createIdeConcurrencyScheduler();
    const readTool = executorOf(wrapTool('custom', {
      effect: (input: unknown): 'read' | 'exec' =>
        (input as { readonly?: boolean }).readonly ? 'read' : 'exec',
      execute: async () => readProbe.execute(),
    }));
    await Promise.all([readTool({ readonly: true }), readTool({ readonly: true })]);
    expect(readProbe.peak()).toBe(2);
    const execTool = executorOf(wrapTool('custom', {
      effect: (input: unknown): 'read' | 'exec' =>
        (input as { readonly?: boolean }).readonly ? 'read' : 'exec',
      execute: async () => execProbe.execute(),
    }));
    await Promise.all([execTool({ readonly: false }), execTool({ readonly: true })]);
    expect(execProbe.peak()).toBe(1);
  });

  it('未知工具或无路径写保持保守串行', async () => {
    const probe = overlapProbe();
    const { wrapTool } = createIdeConcurrencyScheduler();
    const unknown = executorOf(wrapTool('mystery_tool', {
      execute: async () => probe.execute(),
    }));
    await Promise.all([unknown({}), unknown({})]);
    expect(probe.peak()).toBe(1);
  });
});

// info 工具并发调度层单测：shared/exclusive 分类 / 屏障语义 / 错误隔离 / 限流 / 字段透传
import {
  IDE_MAX_SHARED_TOOL_CONCURRENCY,
  classifyIdeToolConcurrency,
  createIdeConcurrencyScheduler,
  wrapToolsWithConcurrencySchedule,
} from '../toolConcurrencyScheduler';

/** 构造带 execute 的假工具定义（只需 execute 字段参与调度） */
function makeTool(
  execute: (input: unknown, options: unknown) => Promise<unknown>,
): {
  description: string;
  inputSchema: Record<string, string>;
  execute: (input: unknown, options: unknown) => Promise<unknown>;
} {
  return { description: 'stub', inputSchema: { kind: 'stub' }, execute };
}

/** 等待微任务队列排空（屏障链推进） */
const flushMicrotasks = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('classifyIdeToolConcurrency', () => {
  it('白名单内只读工具判定为 shared', () => {
    expect(classifyIdeToolConcurrency('read_file')).toBe('shared');
    expect(classifyIdeToolConcurrency('glob')).toBe('shared');
    expect(classifyIdeToolConcurrency('grep')).toBe('shared');
    expect(classifyIdeToolConcurrency('web__search')).toBe('shared');
    expect(classifyIdeToolConcurrency('job_status')).toBe('shared');
    expect(classifyIdeToolConcurrency('TaskCreate')).toBe('shared');
    expect(classifyIdeToolConcurrency('begin_outcome')).toBe('shared');
  });

  it('写类/交互类工具判定为 exclusive', () => {
    expect(classifyIdeToolConcurrency('edit_file')).toBe('exclusive');
    expect(classifyIdeToolConcurrency('write_file')).toBe('exclusive');
    expect(classifyIdeToolConcurrency('run_command')).toBe('exclusive');
    expect(classifyIdeToolConcurrency('terminal')).toBe('exclusive');
    expect(classifyIdeToolConcurrency('ask')).toBe('exclusive');
    expect(classifyIdeToolConcurrency('ask_plan_question')).toBe('exclusive');
  });

  it('未知新工具 fail-safe 判定为 exclusive', () => {
    expect(classifyIdeToolConcurrency('some_future_tool')).toBe('exclusive');
  });
});

describe('wrapToolsWithConcurrencySchedule', () => {
  it('同批 shared 工具并发执行（时间窗重叠）', async () => {
    let running = 0;
    let maxObserved = 0;
    const toolSet = {
      glob: makeTool(async () => {
        running += 1;
        maxObserved = Math.max(maxObserved, running);
        await flushMicrotasks();
        running -= 1;
        return 'glob-ok';
      }),
      grep: makeTool(async () => {
        running += 1;
        maxObserved = Math.max(maxObserved, running);
        await flushMicrotasks();
        running -= 1;
        return 'grep-ok';
      }),
    } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet);
    const globWrapped = (
      wrapped as unknown as Record<
        string,
        { execute: (i: unknown, o: unknown) => Promise<unknown> }
      >
    ).glob;
    const grepWrapped = (
      wrapped as unknown as Record<
        string,
        { execute: (i: unknown, o: unknown) => Promise<unknown> }
      >
    ).grep;
    const [a, b] = await Promise.all([
      globWrapped.execute({}, {}),
      grepWrapped.execute({}, {}),
    ]);
    expect(a).toBe('glob-ok');
    expect(b).toBe('grep-ok');
    expect(maxObserved).toBe(2);
  });

  it('exclusive 执行期间后续 shared 不启动（独占屏障）', async () => {
    const events: string[] = [];
    let resolveWrite!: () => void;
    const toolSet = {
      write_file: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('write-start');
            resolveWrite = () => resolve('write-done');
          }),
      ),
      read_file: makeTool(async () => {
        events.push('read-start');
        return 'read-ok';
      }),
    } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet);
    const byName = (
      wrapped as unknown as Record<
        string,
        { execute: (i: unknown, o: unknown) => Promise<unknown> }
      >
    );
    const writePromise = byName.write_file.execute({}, {});
    const readPromise = byName.read_file.execute({}, {});
    await flushMicrotasks();
    // info exclusive 未完成前 shared 不得启动
    expect(events).toEqual(['write-start']);
    resolveWrite();
    await Promise.all([writePromise, readPromise]);
    expect(events).toEqual(['write-start', 'read-start']);
  });

  it('exclusive 启动前等待全部已排队 shared 完成', async () => {
    const events: string[] = [];
    let resolveRead!: () => void;
    const toolSet = {
      read_file: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('read-start');
            resolveRead = () => resolve('read-ok');
          }),
      ),
      edit_file: makeTool(async () => {
        events.push('edit-start');
        return 'edit-ok';
      }),
    } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet);
    const byName = (
      wrapped as unknown as Record<
        string,
        { execute: (i: unknown, o: unknown) => Promise<unknown> }
      >
    );
    const readPromise = byName.read_file.execute({}, {});
    const editPromise = byName.edit_file.execute({}, {});
    await flushMicrotasks();
    // info shared 未完成前 exclusive 不得启动
    expect(events).toEqual(['read-start']);
    resolveRead();
    await Promise.all([readPromise, editPromise]);
    expect(events).toEqual(['read-start', 'edit-start']);
  });

  it('工具抛错不破坏屏障链：后续工具正常调度', async () => {
    const toolSet = {
      edit_file: makeTool(async () => {
        throw new Error('edit failed');
      }),
      run_command: makeTool(async () => 'cmd-ok'),
      read_file: makeTool(async () => 'read-ok'),
    } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet);
    const byName = (
      wrapped as unknown as Record<
        string,
        { execute: (i: unknown, o: unknown) => Promise<unknown> }
      >
    );
    await expect(byName.edit_file.execute({}, {})).rejects.toThrow(
      'edit failed',
    );
    await expect(byName.run_command.execute({}, {})).resolves.toBe('cmd-ok');
    await expect(byName.read_file.execute({}, {})).resolves.toBe('read-ok');
  });

  it('shared 并发受上限约束（limit=2 时第三个排队）', async () => {
    let running = 0;
    let maxObserved = 0;
    const slowTask = async (): Promise<string> => {
      running += 1;
      maxObserved = Math.max(maxObserved, running);
      await flushMicrotasks();
      running -= 1;
      return 'ok';
    };
    const toolSet = {
      glob: makeTool(slowTask),
      grep: makeTool(slowTask),
      list_dir: makeTool(slowTask),
    } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet, {
      maxSharedConcurrency: 2,
    });
    const byName = (
      wrapped as unknown as Record<
        string,
        { execute: (i: unknown, o: unknown) => Promise<unknown> }
      >
    );
    await Promise.all([
      byName.glob.execute({}, {}),
      byName.grep.execute({}, {}),
      byName.list_dir.execute({}, {}),
    ]);
    expect(maxObserved).toBe(2);
  });

  it('默认并发上限常量为 10', () => {
    expect(IDE_MAX_SHARED_TOOL_CONCURRENCY).toBe(10);
  });

  it('包装保留 execute 外的其他字段', () => {
    const toolSet = {
      read_file: makeTool(async () => 'ok'),
    } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet) as unknown as {
      read_file: { description: string; inputSchema: Record<string, string> };
    };
    expect(wrapped.read_file.description).toBe('stub');
    expect(wrapped.read_file.inputSchema).toEqual({ kind: 'stub' });
  });

  it('无 execute 的工具原样保留不被包装', () => {
    const passthrough = { description: 'no-execute' };
    const toolSet = { meta_tool: passthrough } as never;
    const wrapped = wrapToolsWithConcurrencySchedule(toolSet) as unknown as {
      meta_tool: unknown;
    };
    expect(wrapped.meta_tool).toBe(passthrough);
  });
});

describe('createIdeConcurrencyScheduler tool_search 动态回填支撑', () => {
  it('wrapTool 包装单工具且保留描述/schema 字段', () => {
    const { wrapTool } = createIdeConcurrencyScheduler();
    const original = makeTool(async () => 'mcp-ok');
    const wrapped = wrapTool('mcp__demo__tool', original) as {
      description: string;
      inputSchema: Record<string, string>;
      execute: (i: unknown, o: unknown) => Promise<unknown>;
    };
    expect(wrapped.description).toBe('stub');
    expect(wrapped.inputSchema).toEqual({ kind: 'stub' });
    expect(wrapped.execute).not.toBe(original.execute);
  });

  it('wrapTool 产物执行结果原样透传', async () => {
    const { wrapTool } = createIdeConcurrencyScheduler();
    const wrapped = wrapTool(
      'mcp__demo__tool',
      makeTool(async () => 'result-1'),
    ) as { execute: (i: unknown, o: unknown) => Promise<unknown> };
    await expect(wrapped.execute({}, {})).resolves.toBe('result-1');
  });

  it('同一调度器实例的初始工具与回填工具共享屏障（exclusive 互斥）', async () => {
    const { wrapTool } = createIdeConcurrencyScheduler();
    let exclusiveRunning = false;
    let overlapDetected = false;
    const buildExclusive = (): unknown =>
      wrapTool('mcp__demo__tool', makeTool(async () => {
        if (exclusiveRunning) overlapDetected = true;
        exclusiveRunning = true;
        await flushMicrotasks();
        exclusiveRunning = false;
        return 'done';
      }));
    const first = buildExclusive() as {
      execute: (i: unknown, o: unknown) => Promise<unknown>;
    };
    const second = buildExclusive() as {
      execute: (i: unknown, o: unknown) => Promise<unknown>;
    };
    // info 同一调度器状态：两个 exclusive 工具串行执行，无并发重叠
    await Promise.all([first.execute({}, {}), second.execute({}, {})]);
    expect(overlapDetected).toBe(false);
  });

  it('无 execute 的工具经 wrapTool 原样返回', () => {
    const { wrapTool } = createIdeConcurrencyScheduler();
    const passthrough = { description: 'bare' };
    expect(wrapTool('meta', passthrough)).toBe(passthrough);
  });
});

describe('wait / wait_agent 互斥（同批只允许一个等待者）', () => {
  /** 取包装后工具执行器 */
  const executorOf = (
    wrapped: Record<string, unknown>,
    name: string,
  ): ((input: unknown, options: unknown) => Promise<unknown>) => {
    const entry = wrapped[name] as { execute: (i: unknown, o: unknown) => Promise<unknown> };
    return entry.execute;
  };

  it('wait 与 wait_agent 均判定为 exclusive', () => {
    expect(classifyIdeToolConcurrency('wait')).toBe('exclusive');
    expect(classifyIdeToolConcurrency('wait_agent')).toBe('exclusive');
  });

  it('同批 [TaskCreate, wait] 时 wait 等到 TaskCreate 结算后才启动', async () => {
    const events: string[] = [];
    const wrapped = wrapToolsWithConcurrencySchedule({
      TaskCreate: makeTool(async () => {
        events.push('create-start');
        await flushMicrotasks();
        events.push('create-done');
        return 'task-1';
      }),
      wait: makeTool(async () => {
        events.push('wait-start');
        return 'waited';
      }),
    } as never) as unknown as Record<string, unknown>;
    await Promise.all([
      executorOf(wrapped, 'TaskCreate')({}, {}),
      executorOf(wrapped, 'wait')({}, {}),
    ]);
    expect(events).toEqual(['create-start', 'create-done', 'wait-start']);
  });

  it('同批 [wait, TaskCreate] 时后续 TaskCreate 被等待屏障阻塞', async () => {
    const events: string[] = [];
    let releaseWait: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      wait: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('wait-start');
            releaseWait = () => resolve('waited');
          }),
      ),
      TaskCreate: makeTool(async () => {
        events.push('create-start');
        return 'task-1';
      }),
    } as never) as unknown as Record<string, unknown>;
    const waitPromise = executorOf(wrapped, 'wait')({}, {});
    const createPromise = executorOf(wrapped, 'TaskCreate')({}, {});
    await flushMicrotasks();
    expect(events).toEqual(['wait-start']);
    releaseWait();
    await Promise.all([waitPromise, createPromise]);
    expect(events).toEqual(['wait-start', 'create-start']);
  });

  it('双 wait 同批串行执行', async () => {
    const events: string[] = [];
    let releaseFirst: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      wait: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('wait-1-start');
            releaseFirst = () => resolve('w1');
          }),
      ),
      wait_agent: makeTool(async () => {
        events.push('wait-2-start');
        return 'w2';
      }),
    } as never) as unknown as Record<string, unknown>;
    const first = executorOf(wrapped, 'wait')({}, {});
    const second = executorOf(wrapped, 'wait_agent')({}, {});
    await flushMicrotasks();
    expect(events).toEqual(['wait-1-start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(events).toEqual(['wait-1-start', 'wait-2-start']);
  });

  it('wait 独占期间 shared 读工具不启动', async () => {
    const events: string[] = [];
    let releaseWait: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      wait: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('wait-start');
            releaseWait = () => resolve('waited');
          }),
      ),
      read_file: makeTool(async () => {
        events.push('read-start');
        return 'read-ok';
      }),
    } as never) as unknown as Record<string, unknown>;
    const waitPromise = executorOf(wrapped, 'wait')({}, {});
    const readPromise = executorOf(wrapped, 'read_file')({}, {});
    await flushMicrotasks();
    expect(events).toEqual(['wait-start']);
    releaseWait();
    await Promise.all([waitPromise, readPromise]);
    expect(events).toEqual(['wait-start', 'read-start']);
  });

  it('wait_agent 独占期间后续写工具同样排队', async () => {
    const events: string[] = [];
    let releaseAgentWait: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      wait_agent: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('agent-wait-start');
            releaseAgentWait = () => resolve('agent-waited');
          }),
      ),
      edit_file: makeTool(async () => {
        events.push('edit-start');
        return 'edit-ok';
      }),
    } as never) as unknown as Record<string, unknown>;
    const agentWait = executorOf(wrapped, 'wait_agent')({}, {});
    const edit = executorOf(wrapped, 'edit_file')({}, {});
    await flushMicrotasks();
    expect(events).toEqual(['agent-wait-start']);
    releaseAgentWait();
    await Promise.all([agentWait, edit]);
    expect(events).toEqual(['agent-wait-start', 'edit-start']);
  });
});

describe('依赖感知并行（effect 冲突模型）', () => {
  /** 取包装后工具执行器 */
  const execOf = (
    wrapped: Record<string, unknown>,
    name: string,
  ): ((input: unknown, options: unknown) => Promise<unknown>) =>
    (wrapped[name] as { execute: (i: unknown, o: unknown) => Promise<unknown> }).execute;

  it('不同文件写入并行执行（时间窗重叠）', async () => {
    let running = 0;
    let maxObserved = 0;
    const slowWrite = async (): Promise<string> => {
      running += 1;
      maxObserved = Math.max(maxObserved, running);
      await flushMicrotasks();
      running -= 1;
      return 'ok';
    };
    const wrapped = wrapToolsWithConcurrencySchedule({
      write_file: makeTool(slowWrite),
    } as never) as unknown as Record<string, unknown>;
    await Promise.all([
      execOf(wrapped, 'write_file')({ path: 'a.ts' }, {}),
      execOf(wrapped, 'write_file')({ path: 'b.ts' }, {}),
    ]);
    expect(maxObserved).toBe(2);
  });

  it('同文件写入串行执行', async () => {
    let running = 0;
    let maxObserved = 0;
    const slowWrite = async (): Promise<string> => {
      running += 1;
      maxObserved = Math.max(maxObserved, running);
      await flushMicrotasks();
      running -= 1;
      return 'ok';
    };
    const wrapped = wrapToolsWithConcurrencySchedule({
      write_file: makeTool(slowWrite),
    } as never) as unknown as Record<string, unknown>;
    await Promise.all([
      execOf(wrapped, 'write_file')({ path: 'a.ts' }, {}),
      execOf(wrapped, 'write_file')({ path: 'a.ts' }, {}),
    ]);
    // info 同文件写不重叠
    expect(maxObserved).toBe(1);
  });

  it('读与不同文件写并行', async () => {
    const events: string[] = [];
    let releaseWrite: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      write_file: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('write-start');
            releaseWrite = () => resolve('written');
          }),
      ),
      read_file: makeTool(async () => {
        events.push('read-start');
        return 'read-ok';
      }),
    } as never) as unknown as Record<string, unknown>;
    const writePromise = execOf(wrapped, 'write_file')({ path: 'b.ts' }, {});
    const readPromise = execOf(wrapped, 'read_file')({ path: 'a.ts' }, {});
    await flushMicrotasks();
    // info 不同文件读不被写阻塞
    expect(events).toEqual(['write-start', 'read-start']);
    releaseWrite();
    await Promise.all([writePromise, readPromise]);
  });

  it('读与同文件写串行（读等写完成）', async () => {
    const events: string[] = [];
    let releaseWrite: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      write_file: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('write-start');
            releaseWrite = () => resolve('written');
          }),
      ),
      read_file: makeTool(async () => {
        events.push('read-start');
        return 'read-ok';
      }),
    } as never) as unknown as Record<string, unknown>;
    const writePromise = execOf(wrapped, 'write_file')({ path: 'a.ts' }, {});
    const readPromise = execOf(wrapped, 'read_file')({ path: 'a.ts' }, {});
    await flushMicrotasks();
    // info 同文件读必须等写完成
    expect(events).toEqual(['write-start']);
    releaseWrite();
    await Promise.all([writePromise, readPromise]);
    expect(events).toEqual(['write-start', 'read-start']);
  });

  it('命令与写串行（命令屏障）', async () => {
    const events: string[] = [];
    let releaseCommand: () => void = () => {};
    const wrapped = wrapToolsWithConcurrencySchedule({
      run_command: makeTool(
        () =>
          new Promise((resolve) => {
            events.push('cmd-start');
            releaseCommand = () => resolve('cmd-done');
          }),
      ),
      write_file: makeTool(async () => {
        events.push('write-start');
        return 'ok';
      }),
    } as never) as unknown as Record<string, unknown>;
    const cmdPromise = execOf(wrapped, 'run_command')({}, {});
    const writePromise = execOf(wrapped, 'write_file')({ path: 'a.ts' }, {});
    await flushMicrotasks();
    expect(events).toEqual(['cmd-start']);
    releaseCommand();
    await Promise.all([cmdPromise, writePromise]);
    expect(events).toEqual(['cmd-start', 'write-start']);
  });
});

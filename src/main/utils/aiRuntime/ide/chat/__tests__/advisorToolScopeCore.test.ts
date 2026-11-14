import {
  pickAdvisorTools,
  resolveAdvisorToolNames,
  scopeAdvisorTools,
  type AdvisorToolExecutionOptions,
  type AdvisorToolLike,
} from '../advisorToolScopeCore';

describe('advisorToolScopeCore：工具列表收敛', () => {
  it('名册声明优先且大小写不敏感，缺失工具跳过、去重保序', () => {
    const names = resolveAdvisorToolNames(
      ['read', 'grep', 'edit'],
      ['Read', 'GREP', 'nope', 'read'],
      ['read', 'list_dir'],
    );
    expect(names).toEqual(['read', 'grep']);
  });

  it('未声明时使用默认白名单，仅保留实际存在的工具', () => {
    const names = resolveAdvisorToolNames(['read', 'glob', 'edit'], [], ['read', 'glob', 'list_dir']);
    expect(names).toEqual(['read', 'glob']);
  });

  it('挑选工具保持名字顺序', () => {
    const picked = pickAdvisorTools({ read: 1, grep: 2, edit: 3 }, ['grep', 'read']);
    expect(Object.keys(picked)).toEqual(['grep', 'read']);
  });
});

describe('advisorToolScopeCore：执行作用域', () => {
  it('向工具注入批次上下文并合流中止信号', async () => {
    const controller = new AbortController();
    let seen: AdvisorToolExecutionOptions | undefined;
    const tool: AdvisorToolLike = {
      description: 'read',
      execute: (input: unknown, options: AdvisorToolExecutionOptions) => {
        seen = options;
        return input;
      },
    };
    const scoped = scopeAdvisorTools({ read: tool }, {
      batchId: 'advisor-batch-1',
      toolNames: ['read'],
      signal: controller.signal,
    });
    await scoped.read.execute?.({ path: 'a' }, { toolCallId: 'call-9' });
    expect(seen?.advisorScope?.batchId).toBe('advisor-batch-1');
    expect(seen?.advisorScope?.toolNames).toEqual(['read']);
    expect(seen?.advisorScope?.toolCallId).toBe('call-9');
    // info 无调用级信号时直接使用 advisor 信号
    expect(seen?.abortSignal).toBe(controller.signal);
  });

  it('调用级信号与 advisor 信号合流，任一中止即生效', async () => {
    const advisorController = new AbortController();
    const callController = new AbortController();
    let seen: AbortSignal | undefined;
    const scoped = scopeAdvisorTools(
      {
        read: {
          execute: (_input: unknown, options: AdvisorToolExecutionOptions) => {
            seen = options.abortSignal;
            return 'ok';
          },
        },
      },
      { batchId: 'b', toolNames: ['read'], signal: advisorController.signal },
    );
    await scoped.read.execute?.({}, { abortSignal: callController.signal });
    expect(seen?.aborted).toBe(false);
    advisorController.abort();
    expect(seen?.aborted).toBe(true);
  });

  it(' advisor 已中止时不再启动工具', async () => {
    const controller = new AbortController();
    controller.abort();
    const execute = jest.fn();
    const scoped = scopeAdvisorTools(
      { read: { execute } },
      { batchId: 'b', toolNames: ['read'], signal: controller.signal },
    );
    expect(() => scoped.read.execute?.({}, {})).toThrow(/advisor tool aborted: read/);
    expect(execute).not.toHaveBeenCalled();
  });

  it('无 execute 的工具与其余定义字段原样保留', () => {
    const scoped = scopeAdvisorTools(
      { noop: { description: 'noop' } as AdvisorToolLike },
      { batchId: 'b', toolNames: ['noop'], signal: new AbortController().signal },
    );
    expect(scoped.noop.description).toBe('noop');
    expect(scoped.noop.execute).toBeUndefined();
  });
});

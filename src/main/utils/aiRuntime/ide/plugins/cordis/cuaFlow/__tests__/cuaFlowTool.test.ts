/**
 * cua_flow 宿主工具回归：注册、参数收窄、嵌套 cua_run_code 与错误透传。
 */
import { installCuaFlowTool, type CuaFlowToolContext } from '../cuaFlowTool';
import { narrowFlowArguments, presentCuaFlowCall } from '../cuaFlowToolCore';
import { registerCuaFlowBuiltin } from '../cuaFlowBuiltin';

/** 测试侧读取已注册工具定义的最小接口 */
interface RegisteredTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  output: { schema: unknown; render(args: unknown, value: unknown): unknown };
  execute(args: unknown, exec: unknown): Promise<Record<string, unknown>>;
  presentCall?: (args: unknown) => unknown;
}

/** 一次嵌套批派发的入参 */
interface BatchInput {
  calls: Array<{ type: string; id: string; name: string; arguments: string }>;
  signal: AbortSignal;
  agent?: object;
  toolStep?: { declares: (tool: unknown) => boolean };
}

/** 构造可注入行为的 tools 测试替身 */
function createTools(options: { transport?: object; batch?: Record<string, unknown> } = {}): {
  context: CuaFlowToolContext;
  getRegistered: () => RegisteredTool | undefined;
  calls: BatchInput[];
  disposed: () => boolean;
  setBatch: (value: Record<string, unknown>) => void;
} {
  /** 已注册的工具定义 */
  let registered: RegisteredTool | undefined;
  /** 记录每次嵌套批派发 */
  const calls: BatchInput[] = [];
  /** 当前批返回 */
  let batch = options.batch ?? {
    results: [{ result: { isError: false, value: { logs: ['{"status":"observed","frame":"f1"}'] } } }],
  };
  /** 注册返回的注销是否执行 */
  let disposed = false;
  const context = {
    tools: {
      get(name: string, scope: unknown): unknown {
        return name === 'cua_run_code' && scope !== undefined ? options.transport : undefined;
      },
      register(definition: unknown): () => void {
        registered = definition as RegisteredTool;
        return () => {
          disposed = true;
        };
      },
      async execute(input: BatchInput): Promise<Record<string, unknown>> {
        calls.push(input);
        return batch;
      },
    },
  } as unknown as CuaFlowToolContext;
  return {
    context,
    getRegistered: () => registered,
    calls,
    disposed: () => disposed,
    setBatch: (value) => {
      batch = value;
    },
  };
}

/** 构造最小执行上下文 */
function createExec(agent: object, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    agent,
    signal: new AbortController().signal,
    toolStep: { declares: () => true },
    ...overrides,
  };
}

describe('cua_flow 宿主工具', () => {
  it('注册根工具并用一次嵌套 cua_run_code 完成 observe', async () => {
    const agent = {};
    const transport = {};
    const harness = createTools({ transport });
    const dispose = installCuaFlowTool(harness.context);
    const definition = harness.getRegistered();
    expect(definition?.name).toBe('cua_flow');
    expect(definition?.description).toContain('observe');
    expect(definition?.description).toContain('apply');
    expect(definition?.presentCall?.({ op: 'apply', fields: [['a', 'b']] })).toEqual({
      card: 'generic',
      title: '批量界面操作（1 个字段）',
      kind: 'edit',
    });
    expect(definition?.output.render({}, { status: 'ok' })).toEqual([
      { type: 'text', text: '{"status":"ok"}' },
    ]);

    let deferred = 0;
    let concluded = 0;
    const result = await definition?.execute(
      { op: 'observe', app: 'fixture.exe', query: '名称', statePath: 'C:\\secret.json', ocrPort: 9 },
      createExec(agent),
    );
    expect(result).toEqual({ status: 'observed', frame: 'f1' });
    expect(harness.calls).toHaveLength(1);
    const call = harness.calls[0];
    expect(call.calls[0].name).toBe('cua_run_code');
    expect(call.calls[0].type).toBe('tool-call');
    const nested = JSON.parse(call.calls[0].arguments) as { code: string; description: string };
    expect(nested.description).toBe('cua_flow observe');
    expect(nested.code).toContain('async function runFlowProgram');
    expect(nested.code).toContain('inspect(JSON.stringify(__result))');
    expect(nested.code).toContain('"query":"名称"');
    expect(nested.code).not.toContain('statePath');
    expect(nested.code).not.toContain('ocrPort');

    harness.setBatch({
      results: [{ result: { isError: false, value: { logs: ['{"status":"submitted","guard":"g1"}'] } } }],
      additionalContexts: [{ role: 'user', content: 'context' }],
      concluded: true,
    });
    await definition?.execute(
      { op: 'apply', app: 'fixture.exe', submit: '保存' },
      createExec(agent, {
        deferContext: () => {
          deferred += 1;
        },
        concludeTurn: () => {
          concluded += 1;
        },
      }),
    );
    expect(deferred).toBe(1);
    expect(concluded).toBe(1);
    expect(harness.calls).toHaveLength(2);

    harness.setBatch({ results: [{ result: { isError: false, value: { logs: ['{"status":"done"}'] } } }] });
    await definition?.execute({ op: 'apply', app: 'fixture.exe', submit: '保存' }, createExec(agent));
    const guarded = JSON.parse(harness.calls[2].calls[0].arguments) as { code: string };
    expect(guarded.code).toContain('"guard":"g1"');

    dispose();
    expect(harness.disposed()).toBe(true);
  });

  it('没有 cua_run_code、未声明工具或参数非法时不嵌套执行', async () => {
    const env = createTools({ transport: undefined });
    installCuaFlowTool(env.context);
    const definition = env.getRegistered();
    const unavailable = await definition?.execute(
      { op: 'observe', app: 'fixture.exe' },
      createExec({}),
    );
    expect(unavailable?.status).toBe('error');
    expect(unavailable?.summary).toContain('cua_run_code');
    expect(env.calls).toHaveLength(0);

    const declared = createTools({ transport: {} });
    installCuaFlowTool(declared.context);
    const undeclared = await declared.getRegistered()?.execute(
      { op: 'observe', app: 'fixture.exe' },
      createExec({}, { toolStep: { declares: () => false } }),
    );
    expect(undeclared?.status).toBe('error');
    expect(declared.calls).toHaveLength(0);

    const invalid = await declared.getRegistered()?.execute({ op: 'ocr' }, createExec({}));
    expect(invalid?.status).toBe('error');
    expect(invalid?.summary).toContain('未知 op');
    expect(declared.calls).toHaveLength(0);
  });

  it('嵌套失败、输出截断和日志无法解析均返回可读错误', async () => {
    const env = createTools({ transport: {}, batch: { results: [] } });
    installCuaFlowTool(env.context);
    const definition = env.getRegistered();

    const empty = await definition?.execute({ op: 'status' }, createExec({}));
    expect(empty?.status).toBe('error');
    expect(empty?.summary).toContain('嵌套 cua_run_code 调用失败');

    env.setBatch({
      results: [{ result: { isError: true, error: { message: 'NATIVE_TIMEOUT: too slow' } } }],
    });
    const failed = await definition?.execute({ op: 'status' }, createExec({}));
    expect(failed?.status).toBe('error');
    expect(failed?.summary).toContain('NATIVE_TIMEOUT');

    env.setBatch({
      results: [{ result: { isError: false, value: { logs: ['{"status":"ok"}'], outputTruncated: true } } }],
    });
    const truncated = await definition?.execute({ op: 'status' }, createExec({}));
    expect(truncated?.status).toBe('error');
    expect(truncated?.summary).toContain('截断');

    env.setBatch({
      results: [{ result: { isError: false, value: { logs: ['not-json'] } } }],
    });
    const bad = await definition?.execute({ op: 'status' }, createExec({}));
    expect(bad?.status).toBe('error');
    expect(bad?.summary).toContain('无法解析');
  });

  it('参数收窄只保留固定键，并且卡片标题不会把未知操作标成读取', () => {
    const ok = narrowFlowArguments({
      op: 'observe',
      app: 'fixture.exe',
      fields: [['名称', '值']],
      statePath: 'C:\\x',
      ocrToken: 't',
      profile: true,
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(Object.keys(ok.value).sort()).toEqual(['app', 'fields', 'op']);
    }
    expect(narrowFlowArguments(null).ok).toBe(false);
    expect(narrowFlowArguments({ op: 'ocr' }).ok).toBe(false);
    expect(presentCuaFlowCall({ op: 'wait' }).kind).toBe('read');
    expect(presentCuaFlowCall({ op: 'unknown' }).title).toBe('电脑操作');
  });

  it('builtin 登记为 cordis:cua-flow 且加载后注册工具', () => {
    const loader: { builtins?: Record<string, unknown> } = {};
    expect(registerCuaFlowBuiltin(loader)).toBe(true);
    expect(registerCuaFlowBuiltin(loader)).toBe(true);
    const plugin = loader.builtins?.['cua-flow'] as {
      name: string;
      inject: string[];
      apply: (ctx: unknown) => () => void;
    };
    expect(plugin.name).toBe('cua-flow');
    expect(plugin.inject).toEqual(['tools']);
    const harness = createTools({ transport: {} });
    const dispose = plugin.apply(harness.context);
    expect(harness.getRegistered()?.name).toBe('cua_flow');
    dispose();
    expect(harness.disposed()).toBe(true);
    expect(registerCuaFlowBuiltin(undefined)).toBe(false);
  });
});

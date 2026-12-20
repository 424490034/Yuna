/**
 * guiPlugin 装配层单测（方案 B）。
 *
 * 覆盖：
 *   - 安装后注册 13 个结构化工具，dispose 全部卸载
 *   - 嵌套 tools.execute 派发 raw cua（缺 toolStep/log 字段）
 *   - raw cua 不存在时安装抛错（fail-closed）
 *   - gui_zoom 渲染面（文本元数据 + 图片块）
 *   - 失败结果透传（isError=true 时抛错）
 */
import { installGuiTools, type GuiToolsHost } from '../guiPlugin';

/** 已注册工具定义表（名 → 定义） */
type ToolMap = Record<string, {
  execute: (args: unknown, exec: unknown) => Promise<unknown>;
  output: { render: (args: unknown, value: unknown) => Array<Record<string, unknown>> };
}>;

/** ctx 替身：记录 tools.register 调用并捕获定义（含 computerUse 探测锚点） */
function makeCtx(options: { computerUseProvider?: unknown; omitComputerUseRegistry?: boolean } = {}): {
  ctx: Record<string, unknown>;
  registered: string[];
} {
  const registered: string[] = [];
  /** 名 → 已注册定义（供断言/调用） */
  const defs: ToolMap = {};
  const ctx = {
    // info 探测锚点：preset scope 视角沿 fiber 可读根域 computerUse 注册表
    ...(options.omitComputerUseRegistry
      ? {}
      : { computerUse: { providerName: options.computerUseProvider } }),
    tools: {
      __tools: defs,
      register: (def: { name: string; execute: ToolMap[string]['execute']; output: ToolMap[string]['output'] }) => {
        registered.push(def.name);
        defs[def.name] = def;
        return () => {
          const index = registered.indexOf(def.name);
          if (index >= 0) {
            registered.splice(index, 1);
          }
          delete defs[def.name];
        };
      },
    },
  };
  return { ctx, registered };
}

/** raw cua 替身（按 method/params 分发） */
function makeCuaTool(table: Record<string, (args: Record<string, unknown>) => unknown>): {
  tool: { name: string; execute: (args: Record<string, unknown>) => Promise<unknown> };
  calls: Array<{ method: string; params: Record<string, unknown> }>;
} {
  const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
  const tool = {
    name: 'cua',
    execute: async (args: Record<string, unknown>) => {
      const method = args.method as string;
      const params = (args.params ?? {}) as Record<string, unknown>;
      calls.push({ method, params });
      const handler = table[method];
      if (!handler) {
        throw new Error(`unexpected method ${method}`);
      }
      return handler(params);
    },
  };
  return { tool, calls };
}

/** 构造宿主依赖：toolsService（execute 单调用批派发） */
function makeHost(cuaTool: { execute: (args: Record<string, unknown>) => Promise<unknown> }): {
  host: GuiToolsHost;
  batches: Array<Record<string, unknown>>;
} {
  const batches: Array<Record<string, unknown>> = [];
  const host: GuiToolsHost = {
    toolsService: {
      get: () => ({ name: 'cua' }),
      execute: async (input: {
        calls: Array<{ id: string; type: 'tool-call'; name: string; arguments: string }>;
        signal?: AbortSignal;
        agent?: unknown;
      }) => {
        batches.push(input as unknown as Record<string, unknown>);
        if (!cuaTool) {
          return {
            results: input.calls.map((call) => ({
              callId: call.id,
              result: {
                isError: true as const,
                error: { code: 'UNKNOWN_TOOL', message: `unknown tool ${call.name}` },
              },
            })),
            additionalContexts: [] as unknown[],
            concluded: false,
          };
        }
        const results = [];
        for (const call of input.calls) {
          const args = JSON.parse(call.arguments) as Record<string, unknown>;
          try {
            const value = await cuaTool.execute(args);
            results.push({ callId: call.id, result: { isError: false as const, value } });
          } catch (error) {
            results.push({
              callId: call.id,
              result: {
                isError: true as const,
                error: { code: 'NATIVE_FAILED', message: error instanceof Error ? error.message : String(error) },
              },
            });
          }
        }
        return { results, additionalContexts: [] as unknown[], concluded: false };
      },
    },
  };
  return { host, batches };
}

/** 工具执行上下文替身 */
function makeExec(agent: object): unknown {
  return {
    agent,
    signal: new AbortController().signal,
    deferContext: jest.fn(),
    concludeTurn: jest.fn(),
  };
}

/** 树文本（两元素） */
const TREE_TEXT = [
  '- [el-a] Button "保存" bounds=[10,20,80,30]',
  '- [el-b] Edit "文件名" = "demo.pptx"',
].join('\n');

describe('guiPlugin', () => {
  it('安装后注册 13 个结构化工具，dispose 全部卸载', () => {
    const { ctx, registered } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const { host } = makeHost({ execute: async () => ({}) });
    const dispose = installGuiTools(ctx as never, host);
    expect(registered).toHaveLength(13);
    dispose();
    expect(registered).toHaveLength(0);
  });

  it('computerUse 注册表缺失时安装抛错（fail-closed）', () => {
    const { ctx } = makeCtx({ omitComputerUseRegistry: true });
    const { host } = makeHost({ execute: async () => ({}) });
    expect(() => installGuiTools(ctx as never, host)).toThrow(/cua provider/);
  });

  it('provider 尚未登记时允许安装，执行期报 CUA_UNAVAILABLE，登记后恢复调用', async () => {
    // info 启动竞态：cua-windows 异步准备完成后才登记 providerName，安装期不得因注册表未登记而抛错
    const { ctx, registered } = makeCtx();
    const { tool, calls } = makeCuaTool({ getState: () => ({ appHandle: 'app-1', snapshotId: 'ps-1', tree: TREE_TEXT }) });
    const { host, batches } = makeHost(tool);
    const dispose = installGuiTools(ctx as never, host);
    expect(registered).toHaveLength(13);
    await expect(
      ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec({})),
    ).rejects.toThrow('CUA_UNAVAILABLE');
    expect(batches).toHaveLength(0);
    // info provider 完成登记后无需重挂预设，原工具定义直接恢复派发
    (ctx.computerUse as { providerName?: unknown }).providerName = 'dsh-cua';
    const value = (await ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec({}))) as Record<string, unknown>;
    expect(value.snapshot).toBe('s1');
    expect(calls).toHaveLength(1);
    // info cua 服务重载为新实例后按最新注册表判定，不依赖装配期缓存对象
    ctx.computerUse = { providerName: undefined };
    await expect(
      ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec({})),
    ).rejects.toThrow('CUA_UNAVAILABLE');
    ctx.computerUse = { providerName: 'dsh-cua' };
    await ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec({}));
    expect(calls).toHaveLength(2);
    dispose();
  });

  it('tools 服务缺失时安装抛错（fail-closed）', () => {
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    expect(() => installGuiTools(ctx as never, { toolsService: undefined as never })).toThrow(/tools/);
  });

  it('gui_click 经嵌套批次转发 raw cua（无 toolStep/log 字段）', async () => {
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const { tool, calls } = makeCuaTool({
      getState: () => ({
        appHandle: 'app-1',
        windowId: 'win-1',
        snapshotId: 'ps-1',
        tree: TREE_TEXT,
      }),
      click: () => ({ dispatched: true }),
    });
    const { host, batches } = makeHost(tool);
    const dispose = installGuiTools(ctx as never, host);
    const tools = ctx_tools(ctx);
    // info 同一会话对象：observe 建快照供 click 解析元素 token
    const session = {};
    await tools.gui_observe.execute({ appHandle: 'app-1' }, makeExec(session));
    await tools.gui_click.execute({ element: 'e1' }, makeExec(session));
    // info 嵌套批次只带 calls + agent + signal，无 toolStep/log
    expect(batches).toHaveLength(2);
    expect(batches[1]).not.toHaveProperty('toolStep');
    expect(batches[1]).not.toHaveProperty('log');
    expect((batches[1] as { agent: unknown }).agent).toBeDefined();
    // info raw cua 收到 method/params 结构与 provider 引用
    expect(calls[1]).toMatchObject({
      method: 'click',
      params: { snapshotId: 'ps-1', elementId: 'el-a', mouseButton: 'left' },
    });
    dispose();
  });

  it('gui_zoom 返回 zoomId 并渲染图片块', async () => {
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const png = Buffer.alloc(16, 1).toString('base64');
    const { tool } = makeCuaTool({
      screenshot: () => ({
        mimeType: 'image/png',
        data: png,
        pixelWidth: 4,
        pixelHeight: 4,
        windowId: 'win-1',
        bounds: { x: 0, y: 0, width: 4, height: 4 },
        coordinateSpace: 'screenshot-pixels',
      }),
    });
    const { host } = makeHost(tool);
    // info 宿主裁剪实现：透传截图数据并裁剪至 2x2
    host.cropImage = async () => ({ data: Buffer.alloc(4, 1), width: 2, height: 2 });
    installGuiTools(ctx as never, host);
    const value = (await ctx_tools(ctx).gui_zoom.execute(
      { appHandle: 'app-1', windowId: 'win-1', region: { x: 0, y: 0, width: 2, height: 2 } },
      makeExec({}),
    )) as Record<string, unknown>;
    expect(value.zoomId).toBe('z1');
    expect((value.screenshot as Record<string, unknown>).pixelWidth).toBe(2);
    // info 渲染：文本元数据 + 图片块
    const blocks = ctx_tools(ctx).gui_zoom.output.render({}, value);
    expect(blocks.some((b) => b.type === 'image')).toBe(true);
  });

  it('gui_observe 返回元素 token 列表（快照登记）', async () => {
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const { tool } = makeCuaTool({
      getState: () => ({
        appHandle: 'app-1',
        windowId: 'win-1',
        snapshotId: 'ps-1',
        tree: TREE_TEXT,
      }),
    });
    const { host } = makeHost(tool);
    installGuiTools(ctx as never, host);
    const value = (await ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec({}))) as Record<string, unknown>;
    expect(value.snapshot).toBe('s1');
    expect((value.elements as unknown[]).length).toBe(2);
  });

  it('嵌套失败透传（UNKNOWN_TOOL → GuiToolError）', async () => {
    // info 运行时失败透传：computerUse 锚点在位但嵌套批次失败结果归一 GuiToolError
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const { tool } = makeCuaTool({
      getState: () => ({
        appHandle: 'app-1',
        windowId: 'win-1',
        snapshotId: 'ps-1',
        tree: TREE_TEXT,
      }),
    });
    const failing = makeCuaTool({});
    const merged = {
      name: 'cua',
      execute: async (args: Record<string, unknown>) => {
        const method = args.method as string;
        if (method === 'click') {
          return failing.tool.execute(args);
        }
        return tool.execute(args);
      },
    };
    const { host, batches } = makeHost(merged);
    installGuiTools(ctx as never, host);
    const session = {};
    await ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec(session));
    await expect(
      ctx_tools(ctx).gui_click.execute({ element: 'e1' }, makeExec(session)),
    ).rejects.toThrow(/原生 cua 调用失败|NATIVE_FAILED/);
    expect(batches).toHaveLength(2);
  });

  it('gui_set_value 经元素 token 转发 provider 引用', async () => {
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const { tool, calls } = makeCuaTool({
      getState: () => ({
        appHandle: 'app-1',
        windowId: 'win-1',
        snapshotId: 'ps-1',
        tree: '- [el-b] Edit "文件名" = "demo.pptx"',
      }),
      setValue: () => ({ dispatched: true }),
    });
    const { host } = makeHost(tool);
    installGuiTools(ctx as never, host);
    // info 同一会话对象：observe 建快照供 set_value 解析元素 token
    const session = {};
    await ctx_tools(ctx).gui_observe.execute({ appHandle: 'app-1' }, makeExec(session));
    await ctx_tools(ctx).gui_set_value.execute({ element: 'e1', value: 'new.pptx' }, makeExec(session));
    expect(calls[1]).toMatchObject({
      method: 'setValue',
      params: { snapshotId: 'ps-1', elementId: 'el-b', value: 'new.pptx' },
    });
  });

  it('gui_desktop → findApps 转发（query 缺省 null）', async () => {
    const { ctx } = makeCtx({ computerUseProvider: 'dsh-cua' });
    const { tool, calls } = makeCuaTool({
      findApps: (_params) => [{ id: 'wps', appHandle: 'app-9' }],
    });
    const { host } = makeHost(tool);
    installGuiTools(ctx as never, host);
    const value = (await ctx_tools(ctx).gui_desktop.execute({}, makeExec({}))) as Record<string, unknown>;
    expect((value.apps as unknown[]).length).toBe(1);
    expect(calls[0]).toMatchObject({ method: 'findApps', params: { query: null } });
  });
});

/** 取回已注册的工具定义表 */
function ctx_tools(ctx: Record<string, unknown>): ToolMap {
  const tools = (ctx.tools as { __tools?: ToolMap }).__tools;
  if (!tools) {
    throw new Error('ctx 替身未暴露工具表');
  }
  return tools;
}

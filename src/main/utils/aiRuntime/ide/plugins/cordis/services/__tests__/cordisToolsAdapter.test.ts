/**
 * @jest-environment node
 */
// info tools 适配器测试：注册可见 / 执行三态 / 保留名 / guard / 条件激活 / 回收。
import {
  createCordisToolsService,
  disposeCordisTools,
  executeCordisTool,
  findCordisTool,
} from '../cordisToolsAdapter';
import { disposeCordisContributions } from '../../cordisContributionRegistry';

/** 一个最小工具定义 */
function makeTool(name: string, run: (args: unknown) => Promise<unknown>) {
  return {
    name,
    description: `${name} 描述`,
    parameters: { type: 'object', properties: { q: { type: 'string' } } },
    execute: run,
  };
}

afterEach(() => {
  disposeCordisContributions();
  disposeCordisTools('demo');
});

describe('cordisToolsAdapter', () => {
  it('注册后可从 definitions/schemas 读取且宿主可执行', async () => {
    const service = createCordisToolsService('demo') as {
      register: (def: unknown) => () => void;
      definitions: () => unknown[];
      schemas: () => { name: string; parameters: Record<string, unknown> }[];
    };
    service.register(makeTool('echo_tool', async (args) => ({ echo: args })));

    expect(service.definitions()).toHaveLength(1);
    expect(service.schemas()[0].name).toBe('echo_tool');
    expect(service.schemas()[0].parameters.type).toBe('object');

    const definition = findCordisTool({ pluginId: 'demo', name: 'echo_tool' });
    expect(definition).toBeDefined();
    await expect(
      executeCordisTool({ pluginId: 'demo', name: 'echo_tool', args: { q: 'hi' } }),
    ).resolves.toEqual({ echo: { q: 'hi' } });
  });

  it('工具执行抛错时异常向上传递（宿主记录为失败）', async () => {
    const service = createCordisToolsService('demo') as { register: (def: unknown) => () => void };
    service.register(
      makeTool('boom_tool', async () => {
        throw new Error('boom');
      }),
    );
    await expect(executeCordisTool({ pluginId: 'demo', name: 'boom_tool', args: {} })).rejects.toThrow(
      /boom/,
    );
  });

  it('取消信号在派发前中止执行', async () => {
    const service = createCordisToolsService('demo') as { register: (def: unknown) => () => void };
    let ran = false;
    service.register(
      makeTool('cancel_tool', async () => {
        ran = true;
        return {};
      }),
    );
    const controller = new AbortController();
    controller.abort();
    await expect(
      executeCordisTool({
        pluginId: 'demo',
        name: 'cancel_tool',
        args: {},
        signal: controller.signal,
      }),
    ).rejects.toThrow(/aborted/);
    expect(ran).toBe(false);
  });

  it('保留名 run_code 注册抛错', () => {
    const service = createCordisToolsService('demo') as { register: (def: unknown) => () => void };
    expect(() => service.register(makeTool('run_code', async () => ({})))).toThrow(/reserved/);
  });

  it('同插件重复注册同名工具抛错', () => {
    const service = createCordisToolsService('demo') as { register: (def: unknown) => () => void };
    service.register(makeTool('dup_tool', async () => ({})));
    expect(() => service.register(makeTool('dup_tool', async () => ({})))).toThrow(/already registered/);
  });

  it('guard 拒绝时 checkGuards 返回原因', () => {
    const service = createCordisToolsService('demo') as {
      guard: (fn: (exec: unknown) => string | undefined) => () => void;
      checkGuards: (exec: unknown) => { reason: string } | undefined;
    };
    service.guard(() => 'denied by policy');
    expect(service.checkGuards({})).toEqual({ reason: 'denied by policy' });
  });

  it('无条件工具 executable 可见，条件工具在无条件上下文不可执行', () => {
    const service = createCordisToolsService('demo') as {
      register: (def: unknown, options?: unknown) => () => void;
      executable: (name: string) => unknown;
    };
    service.register(makeTool('plain_tool', async () => ({})));
    service.register(makeTool('cond_tool', async () => ({})), { when: () => true });
    expect(service.executable('plain_tool')).toBeDefined();
    expect(service.executable('cond_tool')).toBeUndefined();
  });

  it('dispose 后工具从宿主执行表中移除', () => {
    const service = createCordisToolsService('demo') as { register: (def: unknown) => () => void };
    const off = service.register(makeTool('temp_tool', async () => ({})));
    expect(findCordisTool({ pluginId: 'demo', name: 'temp_tool' })).toBeDefined();
    off();
    expect(findCordisTool({ pluginId: 'demo', name: 'temp_tool' })).toBeUndefined();
  });
});

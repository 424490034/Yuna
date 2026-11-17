// info 电脑操作能力处理器测试：工具元数据、参数 schema 与宿主动作桥接

// info 桌面会话承载依赖上游监督器（独立 worker 进程），主仓依赖树不含该包：以内核替身驱动
jest.mock(
  '@oh-my-pi/pi-coding-agent/tools/computer/supervisor',
  () => ({
    ComputerSupervisor: class {
      async run() {
        return { displays: [], returnValue: 1, screenshots: [] };
      }
      async capabilities() {
        return { backend: 'test' };
      }
      async close() {}
    },
  }),
  { virtual: true },
);

import {
  COMPUTER_CAPABILITY_PARAMETERS,
  createComputerCapabilityTool,
  isReadOnlyComputerAction,
  type ComputerPreludeFactory,
} from '../computerCapabilityTool';
import type { CapabilityToolSession } from '../capabilityToolTypes';

/** 构造最小能力会话（单测用） */
function makeSession(): CapabilityToolSession {
  return {
    cwd: process.cwd(),
    hasUI: false,
    settings: {},
    getSessionFile: () => null,
    getSessionSpawns: () => null,
    getSessionId: () => 'session-test',
  };
}

describe('computerCapabilityTool', () => {
  it('能力探测判定为只读', () => {
    expect(isReadOnlyComputerAction({ action: 'capabilities' })).toBe(true);
  });

  it('关闭会话判定为执行类', () => {
    expect(isReadOnlyComputerAction({ action: 'close' })).toBe(false);
  });

  it('未知动作按执行类处理', () => {
    expect(isReadOnlyComputerAction({ action: 'mystery' })).toBe(false);
    expect(isReadOnlyComputerAction(undefined)).toBe(false);
  });

  it('只读分档语义保持不变', () => {
    expect(isReadOnlyComputerAction({ action: 'capabilities' })).toBe(true);
    expect(isReadOnlyComputerAction({ action: 'call', chain: [{ method: 'windows', args: [] }] })).toBe(true);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [] }, { method: 'ax', args: [] }],
      }),
    ).toBe(true);
    expect(isReadOnlyComputerAction({ action: 'call', chain: [{ method: 'click', args: [] }] })).toBe(false);
    expect(
      isReadOnlyComputerAction({
        action: 'call',
        chain: [{ method: 'window', args: [] }, { method: 'click', args: [] }],
      }),
    ).toBe(false);
    expect(isReadOnlyComputerAction({ action: 'run', read_only: true })).toBe(true);
    expect(isReadOnlyComputerAction({ action: 'run', read_only: false })).toBe(false);
    expect(isReadOnlyComputerAction({ action: 'close' })).toBe(false);
  });

  it('参数 schema 声明动作枚举', () => {
    const actions = (
      COMPUTER_CAPABILITY_PARAMETERS.properties as Record<string, { enum?: string[] }>
    ).action;
    expect(actions.enum).toEqual(expect.arrayContaining(['capabilities', 'call', 'close']));
  });

  it('缺省链参数在 worker 侧补空数组后再下发', async () => {
    const calls: unknown[] = [];
    const factory: ComputerPreludeFactory = () => ({
      name: 'computer',
      invoke: async (params) => {
        calls.push(params);
        return { content: [] };
      },
    });
    const tool = createComputerCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'call', chain: [{ method: 'windows' }] });
    expect(calls[0]).toEqual({
      action: 'call',
      chain: [{ method: 'windows', args: [] }],
    });
  });

  it('参数 schema 必填动作', () => {
    expect(COMPUTER_CAPABILITY_PARAMETERS.required).toEqual(['action']);
  });

  it('工具名可被模型读取', () => {
    const tool = createComputerCapabilityTool(makeSession(), () => ({
      name: 'computer',
      invoke: async () => ({ content: [] }),
    }));
    expect(tool.name).toBe('computer');
  });

  it('工具描述含行为准则', () => {
    const tool = createComputerCapabilityTool(makeSession(), () => ({
      name: 'computer',
      invoke: async () => ({ content: [] }),
    }));
    expect(tool.description).toContain('clipboard');
    expect(tool.description).toContain('in place');
  });

  it('宿主动作结果经转译后产出内容块', async () => {
    const factory: ComputerPreludeFactory = () => ({
      name: 'computer',
      invoke: async () => ({
        content: [{ type: 'text', text: 'screen captured' }],
        details: { backend: 'win32' },
      }),
    });
    const tool = createComputerCapabilityTool(makeSession(), factory);
    const result = await tool.invoke({ action: 'call', chain: [] });
    expect(result.content[0]).toEqual({ type: 'text', text: 'screen captured' });
    expect(result.details).toEqual({ backend: 'win32' });
  });

  it('图片块经转译后保留数据与类型', async () => {
    const factory: ComputerPreludeFactory = () => ({
      name: 'computer',
      invoke: async () => ({
        content: [{ type: 'image', data: 'BASE64', mimeType: 'image/png' }],
      }),
    });
    const tool = createComputerCapabilityTool(makeSession(), factory);
    const result = await tool.invoke({ action: 'call', chain: [] });
    expect(result.content[0]).toEqual({ type: 'image', data: 'BASE64', mimeType: 'image/png' });
  });

  it('桌面控制器在处理器生命周期内保持单例', async () => {
    const controllers: unknown[] = [];
    const factory: ComputerPreludeFactory = (_session, createController) => {
      controllers.push(createController());
      return {
        name: 'computer',
        invoke: async () => ({ content: [] }),
      };
    };
    const tool = createComputerCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'capabilities' });
    await tool.invoke({ action: 'capabilities' });
    // info 能力句柄懒加载并缓存：上游工厂只被调用一次，桌面控制器随之单例
    expect(controllers).toHaveLength(1);
    expect(controllers[0]).toBeDefined();
  });

  it('释放资源：关闭桌面会话', async () => {
    const tool = createComputerCapabilityTool(makeSession(), () => ({
      name: 'computer',
      invoke: async () => ({ content: [] }),
    }));
    await expect(tool.close?.()).resolves.toBeUndefined();
  });

  it('关闭后下一次调用重建控制器与能力句柄', async () => {
    let created = 0;
    const factory: ComputerPreludeFactory = (_session, createController) => {
      created += 1;
      const controller = createController();
      return {
        name: 'computer',
        invoke: async (params: unknown) => {
          const action = (params as { action?: unknown }).action;
          if (action === 'close') {
            await controller.close();
          }
          return { content: [] };
        },
      };
    };
    const tool = createComputerCapabilityTool(makeSession(), factory);
    await tool.invoke({ action: 'close' });
    await tool.invoke({ action: 'capabilities' });
    expect(created).toBe(2);
  });
});

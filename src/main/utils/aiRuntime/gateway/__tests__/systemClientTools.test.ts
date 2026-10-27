/**
 * @jest-environment node
 */
// info 客户端工具合并层单测：保留名保护、来源告警、hasOwnProperty 判定与代理失效护栏
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 工具注册表 mock 句柄（返回指定命名空间）
const mockGetByName = jest.fn();

jest.mock('../../core/tools', () => ({
  getToolRegistry: () => ({ getByName: mockGetByName }),
}));

import type { ToolSet } from 'ai';
import type { AiRuntimeCore } from '../../core/AiRuntimeCore';
import { aiLogger } from '../../../logger';
import { createClientToolCore, mergeClientTools } from '../systemClientTools';

// info 构造客户端工具（无 execute）
function createClientTool(description: string): ToolSet[string] {
  return { description } as unknown as ToolSet[string];
}

describe('mergeClientTools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetByName.mockReturnValue(undefined);
  });

  // info 无冲突时叠加客户端工具
  it('叠加无冲突的客户端工具', () => {
    // info 内置工具与客户端工具
    const builtin: ToolSet = { builtin_tool: createClientTool('builtin') };
    const client: ToolSet = { client_tool: createClientTool('client') };

    // info 合并结果同时包含两者
    const merged = mergeClientTools(builtin, client);
    expect(merged.builtin_tool).toBe(builtin.builtin_tool);
    expect(merged.client_tool).toBe(client.client_tool);
  });

  // info 保留名即使服务端未注册也不允许客户端注入
  it('保留名工具被拒绝且告警标记为保留', () => {
    // info 客户端伪造保留名
    const client: ToolSet = { tool_invoke: createClientTool('client') };

    // info 合并后保留名不存在
    const merged = mergeClientTools({}, client);
    expect(merged.tool_invoke).toBeUndefined();
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('与保留工具同名，已保留服务端版本: tool_invoke'),
    );
  });

  // info 冲突来源按注册表命名空间区分（内置/MCP/custom）
  it('冲突告警区分 custom 命名空间', () => {
    // info 注册表返回 custom 命名空间
    mockGetByName.mockReturnValue({ namespace: 'custom' });

    // info 合并同名工具
    mergeClientTools({ custom_tool: createClientTool('builtin') }, {
      custom_tool: createClientTool('client'),
    });

    // info 告警携带来源
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('与custom工具同名，已保留服务端版本: custom_tool'),
    );
  });

  // info 原型链属性不算服务端已定义工具（hasOwnProperty 判定）
  it('原型链同名属性不阻止客户端工具注入', () => {
    // info 空对象基底（toString 来自原型链）
    const builtin: ToolSet = {};

    // info 客户端工具可以正常注入
    const merged = mergeClientTools(builtin, {
      toString: createClientTool('client'),
    });
    expect(merged.toString).toBeDefined();
  });
});

describe('createClientToolCore', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetByName.mockReturnValue(undefined);
  });

  // info 无客户端工具时返回原核心实例
  it('无客户端工具时返回原核心实例', () => {
    // info 假核心
    const core = { streamChat: jest.fn() } as unknown as AiRuntimeCore;

    expect(createClientToolCore(core, {})).toBe(core);
  });

  // info 核心未调用适配器时输出护栏告警
  it('核心未调用 createToolAdapter 时告警', async () => {
    // info 假核心：streamChat 不构建工具集
    const core = {
      streamChat: jest.fn(async () => 'ok'),
      createToolAdapter: jest.fn(),
    } as unknown as AiRuntimeCore;
    // info 带客户端工具的代理核心
    const proxied = createClientToolCore(core, {
      client_tool: createClientTool('client'),
    });

    // info 执行一轮流式对话
    await proxied.streamChat({} as Parameters<AiRuntimeCore['streamChat']>[0]);

    // info 护栏告警被触发
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('客户端工具未生效'),
    );
  });

  // info 核心正常调用适配器时不告警
  it('核心调用 createToolAdapter 时不告警', async () => {
    // info 假核心：streamChat 通过 this.createToolAdapter 构建工具集
    const core = {
      streamChat: jest.fn(async function (
        this: { createToolAdapter: () => ToolSet },
      ) {
        this.createToolAdapter();
        return 'ok';
      }),
      createToolAdapter: jest.fn(() => ({})),
    } as unknown as AiRuntimeCore;
    // info 带客户端工具的代理核心
    const proxied = createClientToolCore(core, {
      client_tool: createClientTool('client'),
    });

    // info 执行一轮流式对话
    await proxied.streamChat({} as Parameters<AiRuntimeCore['streamChat']>[0]);

    // info 未触发失效告警
    expect(aiLogger.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('客户端工具未生效'),
    );
  });
});

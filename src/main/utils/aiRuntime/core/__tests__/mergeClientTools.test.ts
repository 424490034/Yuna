/**
 * @jest-environment node
 */
// info 客户端工具合并层单测：保留名保护、来源告警、hasOwnProperty 判定与无冲突叠加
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

jest.mock('../tools', () => ({
  getToolRegistry: () => ({ getByName: mockGetByName }),
}));

import type { ToolSet } from 'ai';
import { aiLogger } from '../../../logger';
import { mergeClientTools } from '../clientTools';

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

  // info 同名工具服务端优先，客户端版本被丢弃并告警
  it('同名工具保留服务端版本', () => {
    // info 服务端与客户端同名工具
    const builtin: ToolSet = { shared_name: createClientTool('builtin') };
    const client: ToolSet = { shared_name: createClientTool('client') };

    // info 合并后保留服务端版本
    const merged = mergeClientTools(builtin, client);
    expect(merged.shared_name).toBe(builtin.shared_name);
    expect(aiLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('已保留服务端版本: shared_name'),
    );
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
    mergeClientTools(
      { custom_tool: createClientTool('builtin') },
      { custom_tool: createClientTool('client') },
    );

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

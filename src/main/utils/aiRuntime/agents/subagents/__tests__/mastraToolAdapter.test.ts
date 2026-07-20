/**
 * @jest-environment node
 */
// info mastraToolAdapter 测试 — 验证 mcpMode 过滤逻辑
// info @mastra/core/tools 无法在 Jest 中解析（依赖 ESM 模块 tokenx），需整体 mock

// info Mock @mastra/core/tools 的 createTool
jest.mock('@mastra/core/tools', () => ({
  createTool: jest.fn((opts: { id: string; description: string }) => ({
    id: opts.id,
    description: opts.description,
    inputSchema: {},
    outputSchema: {},
    execute: async () => ({}),
  })),
}));

// info Mock schemaResolver
jest.mock('../../../../ai/tools/_shared/schemaResolver', () => ({
  resolveToolInputSchema: jest.fn(() => ({})),
}));

// info Mock logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

import { adaptAgentToolsToMastra } from '../mastraToolAdapter';
import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';

// info 辅助：创建非 MCP 工具
function createRegularTool(name: string): AnyAgentTool {
  return {
    name,
    description: `Regular tool ${name}`,
    parameters: { type: 'object', properties: {} },
    execute: async () => ({ success: true }),
  };
}

// info 辅助：创建 MCP 工具（命名格式：mcp__{serverName}__{toolName}）
function createMcpTool(serverName: string, toolName: string): AnyAgentTool {
  return {
    name: `mcp__${serverName}__${toolName}`,
    description: `MCP tool ${serverName}/${toolName}`,
    parameters: { type: 'object', properties: {} },
    execute: async () => ({ success: true }),
  };
}

describe('adaptAgentToolsToMastra - mcpMode', () => {
  // info 基础工具集：2 个普通工具 + 3 个 MCP 工具（来自 2 个 server）
  const baseTools: AnyAgentTool[] = [
    createRegularTool('read_file'),
    createRegularTool('write_file'),
    createMcpTool('server-a', 'search'),
    createMcpTool('server-a', 'analyze'),
    createMcpTool('server-b', 'translate'),
  ];

  it('mcpMode=auto + 空白名单 应包含全部 MCP 工具', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, undefined, 'auto');
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
      'mcp__server-a__search',
      'mcp__server-a__analyze',
      'mcp__server-b__translate',
    ]);
  });

  it('mcpMode=auto + mcpWhitelist 应仅包含白名单内的 MCP 工具', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, ['server-a'], 'auto');
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
      'mcp__server-a__search',
      'mcp__server-a__analyze',
    ]);
  });

  it('mcpMode=manual + 空白名单 应排除全部 MCP 工具', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, [], 'manual');
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
    ]);
  });

  it('mcpMode=manual + 白名单 应仅包含白名单内的 MCP 工具', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, ['server-b'], 'manual');
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
      'mcp__server-b__translate',
    ]);
  });

  it('mcpMode=disabled 应排除全部 MCP 工具', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, ['server-a', 'server-b'], 'disabled');
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
    ]);
  });

  it('mcpMode=undefined（向后兼容）应等同于 auto', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, undefined, undefined);
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
      'mcp__server-a__search',
      'mcp__server-a__analyze',
      'mcp__server-b__translate',
    ]);
  });

  it('mcpMode=undefined + mcpWhitelist 应仍按白名单过滤', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, ['server-a'], undefined);
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
      'mcp__server-a__search',
      'mcp__server-a__analyze',
    ]);
  });

  it('工具名白名单优先于 mcpMode 过滤', () => {
    const result = adaptAgentToolsToMastra(
      baseTools,
      ['read_file', 'mcp__server-a__search'],
      undefined,
      undefined,
      'auto',
    );
    // info 白名单仅包含 read_file 和 mcp__server-a__search
    expect(Object.keys(result)).toEqual([
      'read_file',
      'mcp__server-a__search',
    ]);
  });

  it('spawn_subagent 始终被排除（无论 mcpMode 如何）', () => {
    const toolsWithSpawn = [
      ...baseTools,
      createRegularTool('spawn_subagent'),
    ];
    const result = adaptAgentToolsToMastra(toolsWithSpawn, undefined, undefined, undefined, 'auto');
    expect(result['spawn_subagent']).toBeUndefined();
  });

  it('mcpMode=manual + 白名单含不存在的 server 应排除所有 MCP 工具', () => {
    const result = adaptAgentToolsToMastra(baseTools, undefined, undefined, ['nonexistent-server'], 'manual');
    expect(Object.keys(result)).toEqual([
      'read_file',
      'write_file',
    ]);
  });
});
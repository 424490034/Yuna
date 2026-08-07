// info injectSpawnToolIfAbsent 单测
// info 验证问答模式 spawn_subagent 工具注入逻辑（断裂点 1 修复）

jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock SpawnSubagentTool 及其 Mastra 依赖链（避免 ESM 解析失败）
jest.mock('../../../../ai/tools/builtins/SpawnSubagentTool', () => ({
  createSpawnSubagentTool: jest.fn(() => ({
    name: 'spawn_subagent',
    description: 'mock spawn',
    parameters: { type: 'object', properties: {} },
    execute: async () => '{}',
  })),
}));

// info mock mastraInstance（SpawnSubagentTool 静态依赖）
// info 从 __tests__/ 上两级到 aiRuntime/ 再进 mastra/
jest.mock('../../mastra/mastraInstance', () => ({
  ensureMastra: jest.fn(),
  getMastra: jest.fn(),
}));

// info mock SubagentRegistry（SpawnSubagentTool 静态依赖）
// info 从 __tests__/ 上一级到 agents/ 再进 subagents/
jest.mock('../subagents/SubagentRegistry', () => ({
  getSubagentRegistry: jest.fn(() => ({
    load: jest.fn(),
    getById: jest.fn(),
    getBuiltinStates: jest.fn(),
    listAll: jest.fn(),
  })),
}));

import {
  injectSpawnToolIfAbsent,
  type SubagentAccess,
} from '../subagents/subagentToolInjector';
import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';

// info 构造测试工具
function makeTool(name: string): AnyAgentTool {
  return {
    name,
    description: `tool ${name}`,
    parameters: { type: 'object', properties: {} },
    execute: async () => 'ok',
  } as AnyAgentTool;
}

// info 构造 subagentAccess 配置
function makeSubagentAccess(callableCount: number): SubagentAccess {
  return {
    callerAgentType: 'app',
    resolveCallableSubagents: () =>
      Array.from({ length: callableCount }, (_, i) => ({
        id: `custom:agent-${i}`,
        name: `Agent ${i}`,
        source: 'custom' as const,
        avatar: '🤖',
        systemPrompt: 'test',
        whenToCall: 'test',
        modelRef: null,
        permissionMode: 'default',
        callableAsSubagent: true,
        apiCallable: false,
        heartbeatEnabled: false,
        disabledTools: [],
        mcps: [],
      })),
  };
}

describe('injectSpawnToolIfAbsent', () => {
  it('配置了 subagentAccess 且存在可调用子智能体时追加 spawn_subagent', () => {
    const baseTools = [makeTool('readFile')];
    const result = injectSpawnToolIfAbsent(
      baseTools,
      makeSubagentAccess(2),
    );
    expect(result.length).toBe(2);
    expect(result.some((t) => t.name === 'spawn_subagent')).toBe(true);
    // info 原工具保留
    expect(result[0].name).toBe('readFile');
  });

  it('已含 spawn_subagent 时不重复追加', () => {
    const baseTools = [makeTool('spawn_subagent')];
    const result = injectSpawnToolIfAbsent(
      baseTools,
      makeSubagentAccess(2),
    );
    expect(result.length).toBe(1);
  });

  it('无 subagentAccess 时不注入', () => {
    const baseTools = [makeTool('readFile')];
    const result = injectSpawnToolIfAbsent(baseTools, undefined);
    expect(result.length).toBe(1);
    expect(result.some((t) => t.name === 'spawn_subagent')).toBe(false);
  });

  it('无可用子智能体时不注入', () => {
    const baseTools = [makeTool('readFile')];
    const result = injectSpawnToolIfAbsent(
      baseTools,
      makeSubagentAccess(0),
    );
    expect(result.length).toBe(1);
    expect(result.some((t) => t.name === 'spawn_subagent')).toBe(false);
  });
});

// info types.ts 测试 — 验证 formValuesToParams 数据转换
import { formValuesToParams } from '../types';

describe('formValuesToParams', () => {
  it('正确转换所有字段', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: 'You are a test agent.',
      whenToCall: '当用户需要测试时',
      callableAsSubagent: true,
      disabledTools: ['tool_a', 'tool_b'],
      mcps: ['mcp_server_1'],
      modelRef: 'gpt-4',
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: false,
      semanticRecall: true,
    });

    expect(result).toEqual({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: 'You are a test agent.',
      whenToCall: '当用户需要测试时',
      callableAsSubagent: true,
      disabledTools: ['tool_a', 'tool_b'],
      mcps: ['mcp_server_1'],
      modelRef: 'gpt-4',
      planModelRef: null,
      smallModelRef: null,
      memory: {
        workingMemory: true,
        observationalMemory: false,
        semanticRecall: true,
      },
    });
  });

  it('callableAsSubagent 为 false 时正确映射', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: 'You are a test agent.',
      whenToCall: '测试',
      callableAsSubagent: false,
      disabledTools: [],
      mcps: [],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: true,
      semanticRecall: true,
    });

    expect(result.callableAsSubagent).toBe(false);
  });

  it('disabledTools 为空数组时正确映射', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: '',
      whenToCall: '',
      callableAsSubagent: true,
      disabledTools: [],
      mcps: [],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: true,
      semanticRecall: true,
    });

    expect(result.disabledTools).toEqual([]);
  });

  it('disabledTools 有值时正确映射', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: '',
      whenToCall: '',
      callableAsSubagent: true,
      disabledTools: ['tool_x', 'tool_y', 'tool_z'],
      mcps: [],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: true,
      semanticRecall: true,
    });

    expect(result.disabledTools).toEqual(['tool_x', 'tool_y', 'tool_z']);
  });

  it('mcps 为空数组时正确映射', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: '',
      whenToCall: '',
      callableAsSubagent: true,
      disabledTools: [],
      mcps: [],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: true,
      semanticRecall: true,
    });

    expect(result.mcps).toEqual([]);
  });

  it('mcps 有值时正确映射', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: '',
      whenToCall: '',
      callableAsSubagent: true,
      disabledTools: [],
      mcps: ['server_a', 'server_b'],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: true,
      semanticRecall: true,
    });

    expect(result.mcps).toEqual(['server_a', 'server_b']);
  });

  it('modelRef 为 null 时正确映射', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: '',
      whenToCall: '',
      callableAsSubagent: true,
      disabledTools: [],
      mcps: [],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: true,
      observationalMemory: true,
      semanticRecall: true,
    });

    expect(result.modelRef).toBeNull();
  });

  it('memory 字段正确组合', () => {
    const result = formValuesToParams({
      name: '测试智能体',
      slug: 'test-agent',
      systemPrompt: '',
      whenToCall: '',
      callableAsSubagent: true,
      disabledTools: [],
      mcps: [],
      modelRef: null,
      planModelRef: null,
      smallModelRef: null,
      workingMemory: false,
      observationalMemory: false,
      semanticRecall: false,
    });

    expect(result.memory).toEqual({
      workingMemory: false,
      observationalMemory: false,
      semanticRecall: false,
    });
  });
});